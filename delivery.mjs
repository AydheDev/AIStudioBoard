import {saveFiles} from './attachments.mjs';
import {createHash} from 'node:crypto';

// A request key only coalesces outstanding copies. A completed request may be
// intentionally repeated. Never compare just filenames or truncated titles.
export function requestKey(m,phase,access){
 const hash=createHash('sha256');
 hash.update(JSON.stringify([phase,access,m.delivery,m.brief.trim(),m.source||null]));
 for(const f of m.files||[])hash.update(JSON.stringify(f.context?[f.name,f.kind,f.body,f.context]:[f.name,f.kind,f.body]));
 return hash.digest('hex');
}
export function checkDuplicate(s,pid,thread,key){
 const existing=s.one(`SELECT id FROM jobs WHERE pid=? AND requestKey=? AND
    (thread IS NULL OR thread IS ?) AND status IN ('queued','waiting','running','paused','approval')`,pid,key,thread||null);
 if(existing)throw Error('This message is already on the board. Follow the existing request instead of resending it.');
}

// Called only for an explicit thread/resume rejection before turn/start.
// Keep the original task, permission snapshot, grant, files and worktree.
export function waitForWriter(s,j,now=Date.now()){
 const delay=Math.min(60,3*2**Math.min(5,j.lockCount||0));
 return s.tx(()=>{
  const changed=s.q(`UPDATE jobs SET status='waiting',retryAt=?,lockCount=coalesce(lockCount,0)+1,
   activity=?,started=NULL,problem=NULL WHERE id=? AND thread=? AND saved=1 AND status='running'
   AND coalesce(bridge,'') NOT IN ('sending','queued','responding')`,
   now+delay*1000,'Another app has this chat. Retrying automatically in '+delay+'s.',j.id,j.thread);
  if(changed.changes!==1)throw Error('Chat changed while waiting.');
  if(!j.lockCount)s.event(j.id,'writer','Waiting for the same conversation. Nothing has been sent.');
 });
}
export function retryNow(s,id){
 if(!s.q("UPDATE jobs SET retryAt=1,activity='Reconnecting to this chat' WHERE id=? AND status='waiting' AND retryAt IS NOT NULL",id).changes)
  throw Error('The request has already moved on.');
}
export function pendingWriter(j,now=Date.now()){
 return j.retryAt!=null&&j.retryAt>now;
}

export function holdQuestion(s,id,reply){
 const j=s.job(id);
 if(!j?.question||j.status!=='running'||!j.saved||!j.thread)return false;
 s.q("UPDATE jobs SET status='paused',prior='queued',latest=?,activity='Waiting for your answer' WHERE id=?",reply||j.question,id);
 return true;
}
export function answerQuestion(s,m){
 return s.tx(()=>{
  const j=s.job(m.id);
  if(!j?.question||j.status!=='paused'||j.archived||!j.saved||!j.thread||j.thread!==m.thread||
     j.pid!==m.pid||j.questionSeq!==m.questionSeq)throw Error('This question has changed or was already answered.');
  if(typeof m.body!=='string'||!m.body.trim()||m.body.length>5000)throw Error('Enter an answer or attach a file.');
  saveFiles(s,j.id,m.files||[]);
  s.event(j.id,'guidance','Owner answer to '+JSON.stringify(j.question)+' — '+m.body.trim()+'\nContinue where you stopped. Inspect existing work before changing it. Do not repeat completed steps.');
  s.q("UPDATE jobs SET question=NULL,status='queued',prior=NULL,activity='Answer received',started=NULL,ended=NULL WHERE id=?",j.id);
 });
}
