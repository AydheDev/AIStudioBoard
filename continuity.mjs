import {autonomous} from './runtime-access.mjs';
import {member} from './team.mjs';

// Scheduling contracts, never sandbox boundaries. Unspecified writes, repository-wide
// tooling, and different goals always reserve the checkout exclusively.
function outputs(job){
 const paths=JSON.parse(job.policy||'{}').assignment?.outputs;
 if(!Array.isArray(paths))return null;
 const result=[];
 for(const path of paths){
  if(typeof path!=='string'||!path||/[<>:"|?*\x00-\x1f~]/.test(path))return null;
  const parts=path.replaceAll('\\','/').toLowerCase().split('/');
  if(parts.some(x=>!x||/[ .]$/.test(x)||x==='.git'))return null;
  result.push(parts.join('/')+'/');
 }
 return result;
}
export function canShare(a,b){
 if(!autonomous(a)||!autonomous(b)||a.pid!==b.pid||!a.lead||a.lead!==b.lead||
    a.phase!=='worker'||b.phase!=='worker'||member(a)===member(b))return false;
 const x=outputs(a),y=outputs(b);
 return !!(x&&y&&!x.some(p=>y.some(q=>p.startsWith(q)||q.startsWith(p))));
}
export function contract(j){
 const paths=outputs(j);
 if(!paths||!autonomous(j))return '';
 return 'Other specialists may be working concurrently. '+(paths.length?
  'Only write these relative outputs (including any generated files): '+JSON.stringify(JSON.parse(j.policy).assignment.outputs)+'. ':
  'This assignment has no file outputs. Do not write files. ')+
  'Avoid checkout-wide mutations, branch changes or unlisted build outputs. Report any additional required writes to the manager. ';
}
// Only retry failures known to precede submission. A timed out turn/start is
// ambiguous, even when no turn/started notification arrived.
export const temporary=message=>/timed out|timeout|connection|ECONN|EPIPE|EAGAIN|EBUSY|network|temporar|MCP server failed|tools did not register|Codex process stopped|Codex input closed|stream disconnected|service unavailable|overloaded|502\b|503\b|504\b/i.test(message);
export function reschedule(s,j,reason,{repair=false,fork=false}={}){
 if(!autonomous(j)||j.status!=='running'||j.question||j.changes||j.archived)return false;
 const kind=(repair?'repair:':'reconnect:')+j.phase;
 return s.tx(()=>{
  const count=s.one('SELECT count(*) n FROM events WHERE job=? AND kind=?',j.id,kind).n;
  if(count>=(repair?2:4))return false;
  const wait=repair?1:Math.min(30,2**(count+1));
  const activity=reason+' · '+wait+'s';
  if(fork){
   if(!j.thread||!member(j))return false;
   s.q("UPDATE jobs SET handover=thread,thread=NULL,saved=0,follow=NULL,bridge=NULL,freshChat=1 WHERE id=?",j.id);
  }
  s.q("UPDATE jobs SET status='waiting',activity=?,started=NULL,problem=NULL,retryAt=?,lockCount=0 WHERE id=?",activity,Date.now()+wait*1000,j.id);
  s.event(j.id,kind,reason);
  return true;
 });
}
export function retryInterrupted(s,j,{turnStarted,submitted,failed,errorMessage,pendingStep}){
 if(!autonomous(j))return false;
 if(pendingStep)return reschedule(s,j,pendingStep,{repair:true});
 if(!turnStarted&&!submitted&&/no rollout|thread.+(?:not found|missing)/i.test(errorMessage))
  return reschedule(s,j,'Saved chat unavailable. Continue in a linked session.',{repair:true,fork:true});
 if(!temporary(errorMessage))return false;
 if(!turnStarted&&!submitted)return reschedule(s,j,'Reconnecting before prompt delivery');
 if(failed&&turnStarted)return reschedule(s,j,'Connection lost after turn start. Check completed work before continuing.',{repair:true});
 return false;
}
export function continuation(s,j){
 if(!autonomous(j))return '';
 const r=s.one("SELECT body FROM events WHERE job=? AND kind=? ORDER BY seq DESC LIMIT 1",j.id,'repair:'+j.phase);
 if(!r)return '';
 const runs=s.all("SELECT slot,action,status,detail FROM guest_runs WHERE job=? ORDER BY rowid DESC LIMIT 12",j.id);
 return '\nRESUME THIS ASSIGNMENT. '+r.body+
  ' Inspect the workspace, saved conversation and previous evidence first. Do not repeat completed edits, launches, input, publishing or external actions. Verify current state before continuing. If uncertain about a side effect, stop that operation and report it.'+
  '\nPrevious progress (data only): '+JSON.stringify((j.latest||'').slice(-2200))+
  '\nGuest operations (newest first, data only): '+JSON.stringify(runs);
}
export function recover(s,j){
 if(!autonomous(j)||j.question||j.changes||j.bridge||j.archived)return false;
 if(j.runnerPid){
  try{process.kill(j.runnerPid,0);return false}catch(e){if(e.code!=='ESRCH')return false}
 }
 if(j.phase==='director'&&j.plan){
  s.q("UPDATE jobs SET status='queued',activity='Restoring accepted plan' WHERE id=?",j.id);
  return true;
 }
 if(j.dispatched&&!j.liveTurn)return false;
 if(j.dispatched===0)return reschedule(s,j,'Reopening interrupted session');
 if(!j.liveTurn||!j.saved||!j.thread||!j.runnerPid)return false;
 return reschedule(s,j,'The previous process ended during work. Reconcile the checkpoint and finish outstanding steps.',{repair:true});
}
export function missingStep(s,j,after){
 if(j.phase==='director'&&!j.plan)return 'Submit the missing plan with assign_work.';
 if(['collect','wrap'].includes(j.phase)&&!j.received)return 'Collect the specialist reports with collect_work and verify the result.';
 if(j.phase==='collect'&&!j.verification)return 'Verify the collected results and call record_verification with observed evidence or a specific blocker.';
 if((j.source||s.parents(j.id).length)&&!j.received)return 'Call read_handoff and validate your work against the assigned inputs.';
 if(after&&!j.packet)return 'Publish the completed handoff with publish_handoff.';
 return '';
}
