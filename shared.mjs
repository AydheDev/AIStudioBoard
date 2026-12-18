import {direction} from './autonomy.mjs';
// Sending and observation are separate. The local scheduler never runs a queued
// desktop submission, even after a crash. Match the user item by client id only.
export function sharedInput(j){
 const text=value=>({type:'text',text:value,text_elements:[]});
 const input=[text(j.brief)];
 if(j.desktop)input.push(text('\n\n[Studio Board Director routing for project '+j.pid+'] This is a direct message in the existing Desktop conversation. Respect the current Desktop permissions. Do not restart, duplicate or interrupt existing team assignments.'));
 else if(j.phase==='ask')input.push(text('\n\n[Studio Board Director routing for project '+j.pid+'] Answer the user’s question from this conversation. Planning, design, reviews, checklists and ordinary replies never require the Studio Board plugin. Ignore earlier instructions to stop or reload for missing tools. Do not modify files or run commands. Only for explicit Studio Board agent management requests, use studio_board_list_projects and studio_board_list_agents, then studio_board_create_agents only for explicitly requested missing assignments after checking the project cap. Do not use Computer Use, UI automation, shell commands or database edits for agent management. If these tools are unavailable, explain only the action that could not be performed, never claim it succeeded, and still answer the rest. '+direction(JSON.parse(j.policy||'{}').autonomy)));
 if(j.context)input.push(text(j.context));
 return [...input,...(j.attachmentInput||[])];
}
export const relayed=j=>['sending','queued','responding'].includes(j?.bridge);
export function mayRelay(j){
 const p=JSON.parse(j?.policy||'{}');
 if(['chat','edit','guarded','full'].includes(p.access)||j?.phase==='ask'&&p.askAccess==='chat')return false;
 return !!(j?.saved&&j.thread&&j.follow&&!j.lead&&!j.source&&!j.changes&&!j.prior&&['ask','custom'].includes(j.phase));
}
export function canHandoff(j){
 return !!(j?.status==='waiting'&&j.retryAt&&j.lockCount&&!j.archived&&!j.bridge&&
  JSON.parse(j.policy||'{}').access==='read'&&mayRelay(j));
}
// Return visible chat text only. Never export tools, internal prompts or attachments.
// Local turns are already in the job history. Old clients lack turn IDs, so
// also recognize their prompt envelope and the original relay routing note.
export function desktopTurns(turns,localIds){
 const out=[];
 for(const t of turns){
  if(!t.id||!t.startedAt||!Array.isArray(t.items))continue;
  const users=t.items.filter(i=>i.type==='userMessage');
  if(!users.length||users.some(i=>localIds.has(i.clientId)))continue;
  const parts=users.flatMap(i=>i.content||[]);
  const lines=parts.filter(c=>c.type==='text'&&typeof c.text==='string').map(c=>c.text.trim());
  if(lines.some(s=>s.startsWith('Studio Board · ')||s.includes('[Studio Board Director routing for project ')))continue;
  const prompt=lines.filter(s=>!/^<(environment_context|permissions instructions|app-context|image\b|\/image>)/i.test(s)&&!s.startsWith('# AGENTS.md instructions')).join('\n');
  const visible=prompt.replace(/^# Files mentioned by the user:[\s\S]*?# My request for Codex:\s*/i,'').trim();
  const body=(visible.startsWith('# Files mentioned by the user:')?'[Attached files]':visible)|| (parts.some(c=>/image/i.test(c.type))?'[Image]':'');
  if(!body)continue;
  const answer=t.items.filter(i=>i.type==='agentMessage'&&i.text).at(-1)?.text||'';
  out.push({id:t.id,created:t.startedAt*1000,brief:body.slice(0,8000),result:answer.slice(0,25000),status:t.status});
 }
 return out.reverse();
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
 async function findPage(method,params,match){
  let cursor;
  for(let n=0;n<5;n++){
   const page=await request(method,{...params,cursor});
   const found=page.data.find(match);
   if(found||!page.nextCursor)return found;
   if(cursor===page.nextCursor)break;
   cursor=page.nextCursor;
  }
  throw Error('Incomplete conversation history');
 }
 const queued=async j=>{
  return findPage('thread/queue/list',{threadId:j.thread,limit:100},x=>x.clientUserMessageId===j.id);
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
   let item,readQueue=true;
   try{item=await queued(j)}catch{
    // History may be available even when queue/list isn't.
    readQueue=false;
   }
   if(closing())return;
   if(item){if(j.bridge!=='queued')update(id,'queued','Queued in the same chat. Open it in ChatGPT if it stays queued.');return}
   const t=await findPage('thread/turns/list',{threadId:j.thread,itemsView:'full',limit:12,sortDirection:'desc'},
    t=>t.items?.some(i=>i.type==='userMessage'&&i.clientId===id));
   if(closing())return;
   const expired=Date.now()-j.started>120000;
   if(!t){
    if(!readQueue&&!j.activity?.startsWith('Reconnecting'))update(id,j.bridge,'Reconnecting to Desktop. Checking delivery without resending.');
    if(expired&&readQueue)finish(j,'review','Unable to confirm delivery. Check the original chat before sending again.');
    return;
   }
   const last=s.one("SELECT kind FROM events WHERE job=? AND kind IN ('guidance','guidanceReceived') ORDER BY seq DESC LIMIT 1",id);
   if(last?.kind==='guidance')s.event(id,'guidanceReceived','Desktop received guidance with this message.');
   const answer=t.items.filter(i=>i.type==='agentMessage'&&i.text).at(-1)?.text;
   // Cross-process readers can see an interrupted placeholder for a live turn.
   if(t.status==='completed'&&answer)return finish(j,'completed','',answer.slice(0,25000));
   if(t.status==='failed'||t.status==='interrupted'&&t.completedAt||t.status==='completed'&&expired)
    return finish(j,'review','Check this turn in ChatGPT. No second message was sent.');
   if(j.bridge!=='responding')update(id,'responding','ChatGPT is working in the original chat…');
  }catch{
   if(!closing()&&Date.now()-j.started>120000&&j.bridge==='sending')
    return finish(j,'review','Delivery could not be confirmed. Check this chat in ChatGPT before sending again.');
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
