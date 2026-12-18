import {saveFiles} from './attachments.mjs';
import {active} from './store.mjs';
// A revision reuses the assignment and its saved session, not a new goal.
// Record the last proposal before clearing anything needed by the next turn.
export function requestChanges(s,j,m,changes=null,plan=null){
 const text=typeof m.body==='string'?m.body.trim():'';
 if(!text||text.length>5000)throw Error('Describe the changes in up to 5,000 characters.');
 if(j?.status!=='approval'||j.archived||!j.saved||!j.thread||m.attempt!==j.attempt||
    (!changes&&!['director','wrap'].includes(j.phase))||!!j.changes!==!!changes)
  throw Error('Review the current proposal before requesting changes.');
 s.tx(()=>{
  if(plan)s.q('UPDATE jobs SET policy=?,model=?,effort=?,normalEffort=?,pin=NULL,reason=? WHERE id=?',plan.policy,plan.model,plan.effort,plan.effort,plan.reason,j.id);
  s.event(j.id,'proposal',j.plan||j.result||j.latest||j.title);
  s.event(j.id,'revision',text);
  saveFiles(s,j.id,m.files||[]);
  s.q("UPDATE jobs SET status='queued',activity='Revision requested',attempt=attempt+1,plan=NULL,received=0,started=NULL,ended=NULL,latest=NULL,result=NULL,problem=NULL,changes=? WHERE id=?",
   changes?JSON.stringify(changes):null,j.id);
 });
}
export function archive(s,id,hide){
 if(typeof hide!=='boolean')throw Error('Unknown archive operation.');
 const j=s.job(id);
 if(!j||active(j.status))throw Error('Finish or cancel this assignment before archiving.');
 s.q('UPDATE jobs SET archived=? WHERE id=?',Number(hide),id);
 s.event(id,'archive',hide?'Archived locally':'Restored to board');
}
export function archiveOutside(s,key,hide,rows){
 const row=rows.find(t=>t.key===key);
 if(!hide){
  s.q('DELETE FROM hidden_sessions WHERE key=?',key);
  return;
 }
 if(!row||row.job||!['completed','failed','interrupted','cancelled','passed','review'].includes(row.status))throw Error('Only finished sessions can be hidden.');
 s.q('INSERT OR REPLACE INTO hidden_sessions VALUES(?,?,?,?,?)',key,row.pid||'',row.title,row.at,Date.now());
}
export function activeDirector(s,pid){
 return s.one("SELECT * FROM jobs WHERE pid=? AND phase='ask' AND archived=0 AND status IN ('queued','running') ORDER BY rowid DESC LIMIT 1",pid);
}
export function checkSteer(s,id,pid,body,turnId,session,files=[]){
 const j=s.job(id);
 if(!j||j.pid!==pid||j.archived||j.status!=='running'||!session||turnId&&turnId!==session.turnId)
  throw Error('That turn has ended or changed. Review the draft and send again.');
 if(typeof body!=='string'||!body.trim()||body.length>5000)throw Error('Write a message up to 5,000 characters.');
 return session.steer(body.trim(),files);
}
export function queueGuidance(s,id,pid,body){
 const j=s.job(id);
 if(!j||j.pid!==pid||j.archived||!['queued','waiting'].includes(j.status)||j.changes)
  throw Error('Assignment changed. Review the message and send it again.');
 if(!body?.trim()||body.length>5000)throw Error('Write up to 5,000 characters.');
 const previous=s.one("SELECT body FROM events WHERE job=? AND kind IN ('guidance','guidanceReceived') ORDER BY seq DESC LIMIT 1",id);
 if(previous?.body===body.trim())throw Error('This guidance is already saved. It has not been sent again.');
 if(guidance(s,id).length+body.length>12000)throw Error('Too much pending guidance. Wait for this turn to start.');
 s.event(id,'guidance',body.trim());
}
export function guidance(s,id){
 return s.all("SELECT body FROM events WHERE job=? AND kind='guidance' AND seq>coalesce((SELECT max(seq) FROM events WHERE job=? AND kind IN ('guidanceReceived','guidanceForwarded')),0) ORDER BY seq",id,id).map(r=>r.body).join('\n');
}
