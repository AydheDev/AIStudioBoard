import {createHash} from 'node:crypto';

// A request key only coalesces outstanding copies. A completed request may be
// intentionally repeated. Never compare just filenames or truncated titles.
export function requestKey(m,phase,access){
 const hash=createHash('sha256');
 hash.update(JSON.stringify([phase,access,m.delivery,m.brief.trim(),m.source||null]));
 for(const f of m.files||[])hash.update(JSON.stringify([f.name,f.kind,f.body]));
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
