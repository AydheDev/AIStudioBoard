// Sending and observation are separate. The local scheduler never runs a queued
// desktop submission, even after a crash. Match the user item by client id only.
export function sharedInput(j){
 const text=value=>({type:'text',text:value,text_elements:[]});
 const input=[text(j.brief)];
 if(j.phase==='ask')input.push(text('\n\n[Studio Board Director routing for project '+j.pid+'] For Studio Board agent management, use only the built-in studio_board_list_projects, studio_board_list_agents and studio_board_create_agents MCP tools. Only create agents if explicitly requested above. Check the existing roles and project cap first. Do not use Computer Use, UI automation, shell commands or database edits for agent management. If these tools are missing, report that the Studio Board plugin needs to reload and stop.'));
 return input;
}
export const relayed=j=>['sending','queued','responding'].includes(j?.bridge);
export function mayRelay(j){
 return !!(j?.saved&&j.thread&&j.follow&&!j.lead&&!j.source&&!j.changes&&!j.prior&&['ask','custom'].includes(j.phase));
}
export function sharedChat(s,request,settle,refresh,closing){
 const busy=new Set();
 function update(id,bridge,activity){
  s.q("UPDATE jobs SET bridge=?,activity=? WHERE id=?",bridge,activity,id);
  refresh();
 }
 function finish(j,status,problem='',answer=''){
  s.tx(()=>{
   s.q('UPDATE jobs SET bridge=? WHERE id=?',status==='completed'?'done':'checked',j.id);
   settle(j.id,status,problem,answer);
  });
  refresh();
 }
 const queued=async j=>{
  const page=await request('thread/queue/list',{threadId:j.thread,limit:100});
  return page.data.find(x=>x.clientUserMessageId===j.id);
 };
 async function send(j){
  if(!mayRelay(j)||j.bridge!=='allowed'||j.status!=='running'||busy.has(j.id))throw Error('This message cannot be sent to ChatGPT.');
  const original=s.job(j.follow);
  if(original?.thread!==j.thread||original?.pid!==j.pid)throw Error('Saved chat changed.');
  const id=j.id;
  busy.add(id);
  s.q("UPDATE jobs SET status='waiting',bridge='sending',model=NULL,effort=NULL,reason='Using the original chat settings',activity='Sending to the same chat…' WHERE id=?",id);
  s.event(id,'shared','Sending the message to the original chat');
  refresh();
  try{
   const {queuedSubmission}=await request('thread/queue/add',{threadId:j.thread,clientUserMessageId:id,input:sharedInput(j)});
   if(closing())return;
   if(queuedSubmission?.clientUserMessageId!==id)throw Error('Missing receipt');
   update(id,'queued','Queued in the same chat. Open it in ChatGPT if it stays queued.');
  }catch{
   if(!closing())update(id,'sending','Checking delivery in ChatGPT. Do not resend.');
  }finally{busy.delete(id)}
 }
 async function observe(j){
  const id=j.id;
  if(busy.has(id))return;
  busy.add(id);
  try{
   const item=await queued(j);
   if(closing())return;
   if(item){if(j.bridge!=='queued')update(id,'queued','Queued in the same chat. Open it in ChatGPT if it stays queued.');return}
   const result=await request('thread/turns/list',{threadId:j.thread,itemsView:'full',limit:6,sortDirection:'desc'});
   if(closing())return;
   const t=result.data.find(t=>t.items?.some(i=>i.type==='userMessage'&&i.clientId===id));
   const expired=Date.now()-j.started>120000;
   if(!t){
    if(expired)finish(j,'review','Unable to confirm delivery. Check the original chat before sending again.');
    return;
   }
   const answer=t.items.filter(i=>i.type==='agentMessage'&&i.text).at(-1)?.text;
   // Cross-process readers can see an interrupted placeholder for a live turn.
   if(t.status==='completed'&&answer)return finish(j,'completed','',answer.slice(0,25000));
   if(t.status==='failed'||t.status==='interrupted'&&t.completedAt||t.status==='completed'&&expired)
    return finish(j,'review','Check this turn in ChatGPT. No second message was sent.');
   if(j.bridge!=='responding')update(id,'responding','ChatGPT is working in the original chat…');
  }catch{
   if(!closing()&&!j.activity?.startsWith('Reconnecting'))update(id,j.bridge,'Reconnecting to ChatGPT. Check the original chat before resending.');
  }finally{busy.delete(id)}
 }
 async function withdraw(j){
  if(j?.bridge!=='queued'||busy.has(j.id))throw Error('Check the current queue in ChatGPT.');
  busy.add(j.id);
  try{
   const item=await queued(j);
   if(!item||closing())throw Error('Message already picked up.');
   const r=await request('thread/queue/delete',{threadId:j.thread,queuedSubmissionId:item.id});
   if(!r.deleted)throw Error('Already started');
   if(!closing())finish(j,'cancelled','Removed from the ChatGPT queue.');
  }finally{busy.delete(j.id)}
 }
 function tick(){
  if(closing())return;
  for(const j of s.all("SELECT * FROM jobs WHERE status='waiting' AND bridge IN ('sending','queued','responding')"))void observe(j);
 }
 return {send,observe,tick,withdraw};
}
