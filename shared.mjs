import {currentThread} from './team.mjs';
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
// Only a saved Director request can become a reviewed team brief. Replies,
// started turns and work with a candidate must keep their existing lifecycle.
export function recoverable(j){
 if(j?.phase!=='ask'||!j.saved||!j.thread||j.archived||j.changes||j.lead||j.source||j.attempt)return false;
 return !!(j.status==='waiting'&&(j.retryAt&&!j.bridge||['queued','sending'].includes(j.bridge))||
  j.status==='queued'&&j.bridge==='desktop'||j.bridge==='checked'&&['cancelled','review'].includes(j.status));
}
const queueNotice='Queued in Desktop. No reply has started.';
const deliveryTimeout=120000;
export function sharedChat(s,request,settle,refresh,closing){
 const busy=new Set(),polls=new Map();
 function update(id,bridge,activity){
  s.q("UPDATE jobs SET bridge=?,activity=? WHERE id=?",bridge,activity,id);
  refresh();
 }
 function finish(j,status,problem='',answer='',pickedUp=j.bridge==='responding'){
  s.tx(()=>{
   s.q('UPDATE jobs SET bridge=? WHERE id=?',status==='completed'?'done':pickedUp?'pickedUp':'checked',j.id);
   settle(j.id,status,problem,answer);
  });
  refresh();
 }
 async function findPage(method,params,match,sentAt){
  const visited=new Set();
  let cursor;
  for(let n=0;n<50;n++){
   const page=await request(method,{...params,cursor});
   const found=page.data.find(match);
   if(found||!page.nextCursor)return found;
   // Turns are newest first. Allow for second precision and clock skew.
   if(sentAt&&page.data.some(t=>t.startedAt>0&&t.startedAt*1000<sentAt-60000))return;
   if(visited.has(page.nextCursor))break;
   visited.add(page.nextCursor);
   cursor=page.nextCursor;
  }
  throw Error('Incomplete conversation history');
 }
 const turn=j=>findPage('thread/turns/list',{threadId:j.thread,itemsView:'full',limit:12,sortDirection:'desc'},
  t=>t.items?.some(i=>i.type==='userMessage'&&i.clientId===j.id),j.started);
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
   update(id,'queued',queueNotice);
  }catch{
   if(!closing())update(id,'sending','Checking delivery in ChatGPT. Do not resend.');
  }finally{busy.delete(id)}
 }
 function observe(j){
  if(polls.has(j.id))return polls.get(j.id);
  const poll=check(j).finally(()=>polls.delete(j.id));
  polls.set(j.id,poll);
  return poll;
 }
 async function check(j){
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
   const expired=Date.now()-j.started>deliveryTimeout;
   if(item&&j.bridge!=='responding'){
    if(j.bridge!=='queued'||j.activity!==queueNotice)update(id,'queued',queueNotice);
    return;
   }
   const t=await turn(j);
   if(closing())return;
   if(!t){
    if(!readQueue&&!j.activity?.startsWith('Reconnecting'))update(id,j.bridge,'Reconnecting to Desktop. Checking delivery without resending.');
    if(expired&&j.bridge==='responding')return finish(j,'review','Desktop started this message but its reply is unavailable. Check the original chat.');
    if(expired)finish(j,'review','No Desktop reply confirmed. Use Recover & delegate to check delivery before starting any work.');
    return;
   }
   const last=s.one("SELECT kind FROM events WHERE job=? AND kind IN ('guidance','guidanceReceived') ORDER BY seq DESC LIMIT 1",id);
   if(last?.kind==='guidance')s.event(id,'guidanceReceived','Desktop received guidance with this message.');
   const answer=t.items.filter(i=>i.type==='agentMessage'&&i.text).at(-1)?.text;
   // Cross-process readers can see an interrupted placeholder for a live turn.
   if(t.status==='completed'&&answer)return finish(j,'completed','',answer.slice(0,25000));
   if(t.status==='failed'||t.status==='interrupted'&&t.completedAt||t.status==='completed'&&expired)
    return finish(j,'review','Check this turn in ChatGPT. No second message was sent.','',true);
   if(t.status==='interrupted'&&expired)return finish(j,'review','Desktop stopped reporting progress. Check the original chat.','',true);
   if(j.bridge!=='responding')update(id,'responding','ChatGPT is working in the original chat…');
  }catch{
   if(!closing()&&Date.now()-j.started>deliveryTimeout)
    return finish(j,'review',j.bridge==='responding'?'Desktop started this message. Check the original chat for the reply.':'Desktop unavailable. Your message is saved. Recheck delivery before delegating.');
   if(!closing()&&!j.activity?.startsWith('Reconnecting'))update(id,j.bridge,'Reconnecting to ChatGPT. Check the original chat before resending.');
  }finally{busy.delete(id)}
 }
 // Wait for any in-flight poll before claiming the queue entry. Never race a
 // poll with deletion, infer a withdrawal from an error or replay a message.
 async function recover(m){
  const {id,pid,thread}=m;
  if(polls.has(id))await polls.get(id);
  function original(){
   if(closing())throw Error('Studio Board is closing.');
   const j=s.job(id);
   if(!recoverable(j)||j.pid!==pid||j.thread!==thread||currentThread(s,pid)!==thread||
      s.one("SELECT 1 FROM events WHERE job=? AND kind IN ('turn','tool','done')",id))
    throw Error('This request or its Director changed. Check the current chat.');
   return j;
  }
  const j=original();
  if(busy.has(id))throw Error('Delivery is being checked. Try again shortly.');
  busy.add(id);
  try{
   const local=j.retryAt||j.bridge==='desktop';
   if(!local){
    let item,started;
    try{item=await queued(j);started=await turn(j)}
    catch{throw Error('Cannot verify Desktop delivery yet. Nothing was delegated. Try again when connected.')}
    original();
    if(started){
     const answer=started.items.filter(i=>i.type==='agentMessage'&&i.text).at(-1)?.text;
     if(started.status==='completed'&&answer)finish(j,'completed','',answer.slice(0,25000));
     else if(started.status==='inProgress'||started.status==='interrupted'&&!started.completedAt){
      s.q("UPDATE jobs SET status='waiting',ended=NULL,problem=NULL WHERE id=?",id);
      update(id,'responding','Desktop picked up the message. Checking for a reply…');
     }else finish(j,'review','Desktop picked up this message. Check the original chat.','',true);
     throw Error('Desktop already picked up this message. No second request was created.');
    }
    if(item){
     if(!item.id)throw Error('Missing queue receipt. Recheck delivery.');
     const reply=await request('thread/queue/delete',{threadId:thread,queuedSubmissionId:item.id}).catch(()=>null);
     if(!reply?.deleted)throw Error('Withdrawal was not confirmed. Check delivery again before delegating.');
    }else if(j.bridge!=='checked'||j.status!=='cancelled'&&Date.now()-j.started<deliveryTimeout){
     throw Error('The message left the queue. Wait for the delivery check before recovering it.');
    }
   }
   if(closing())return;
   s.tx(()=>{
    original();
    s.q("UPDATE jobs SET status='review',bridge='goalReview',retryAt=NULL,lockCount=0,ended=?,activity=NULL,problem=? WHERE id=?",
     Date.now(),'Saved for team review. Check the brief and access before delegating.',id);
    s.event(id,'goalReview','Recovered Director message for review. No team assignment started.');
   });
   refresh();
  }finally{busy.delete(id)}
 }
 async function withdraw(j){
  if(j&&polls.has(j.id))await polls.get(j.id);
  if(j)j=s.job(j.id);
  if(j?.bridge!=='queued'||busy.has(j.id))throw Error('Check the current queue in ChatGPT.');
  busy.add(j.id);
  try{
   const item=await queued(j);
   if(!item?.id||closing())throw Error('Message already picked up.');
   const r=await request('thread/queue/delete',{threadId:j.thread,queuedSubmissionId:item.id});
   if(!r.deleted)throw Error('Already started');
   if(!closing())finish(j,'cancelled','Removed from the ChatGPT queue.');
  }finally{busy.delete(j.id)}
 }
 function tick(){
  if(closing())return;
  for(const j of s.all("SELECT * FROM jobs WHERE status='waiting' AND bridge IN ('sending','queued','responding')"))void observe(j);
 }
 return {send,observe,tick,withdraw,recover};
}
