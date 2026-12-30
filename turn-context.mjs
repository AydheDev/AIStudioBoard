import {direction} from './autonomy.mjs';
import {autonomous} from './runtime-access.mjs';
import {directWriter} from './full-access.mjs';
import {writable} from './integration.mjs';
import {contract} from './continuity.mjs';
import {handover,roster} from './team.mjs';
import {readGoal} from './goal-criteria.mjs';
import {guidance} from './conversations.mjs';

// Resolve the current Director on every attempt, including linked-session
// recovery. Never follow a reused thread, a handoff or an unrelated project.
function directorGoal(s,j){
 if(!['route','wrap','director','collect','worker'].includes(j.phase))return;
 let root=j.lead?j:s.job(j.id);
 if(!root||root.pid!==j.pid)return;
 for(let i=0;i<2&&root.lead;i++){
  root=s.job(root.lead);
  if(!root||root.pid!==j.pid)return;
 }
 const goal=readGoal(root);
 if(!goal)return;
 const {request,nextId,...current}=goal;
 if(request!==j.brief)current.request=request;
 if(current.criteria.length===1&&current.criteria[0].requirement===request)
  current.criteria[0].requirement='Original owner request';
 // Preserve owner guidance across route, manager and recovery turns. Pending
 // messages (including the forwarded batch) already have their own input.
 const pending=guidance(s,j.id);
 const notes=s.all("SELECT body FROM events WHERE job=? AND kind IN ('guidance','steer') ORDER BY seq DESC LIMIT 12",root.id);
 let size=0;
 for(const {body} of notes){
  if(pending&&('\n'+pending+'\n').includes('\n'+body+'\n'))continue;
  size+=body.length;
  if(size>12000)break; // Never cut a qualification or negation off a message.
  (current.guidance??=[]).unshift(body);
 }
 return current;
}

// Keep application policy separate from all user-controlled text. Scope it to
// one turn because Studio and Desktop may take turns writing the same thread.
export function turnContext(j,p,s,{guests=false,git=false,after,catalog=[]}={}){
 const policy=JSON.parse(j.policy||'{}'),host=autonomous(j),write=writable(j),full=directWriter(j);
 const chat=policy.access==='chat'||(!policy.access&&j.phase==='ask'&&policy.askAccess==='chat');
 const rules=['This Studio turn only.'];
 const data=[];
 if(chat){
  rules.push('Conversation and explicit attachments only. No files or commands.');
 }else{
  if(host)rules.push('Work independently in scope. Preserve user changes. Verify results. No publishing or external contact without explicit request.');
  else{
   rules.push('Stay in project. No direct network, external agents or contact.');
   if(full)rules.push('Edit directly and verify. Preserve user work. Confirm destructive, architectural or permission changes. Branch or commit only on request.');
   else if(write){
    rules.push('Use studio edit_file only within assigned sparse scope. No shell, builds, test infrastructure changes or Git mutations. Board commits and tests.');
    data.push(['Editable paths',policy.sparse]);
   }else rules.push(p.path?'Read only. Use studio file tools as needed.':'Brief only. No files or commands.');
  }
  if(git)rules.push('For requested Git changes use granted Studio Git tools with current HEAD. Never force push or expose credentials.');
  if(guests)rules.push('For VM work use only studio guesthouse_* tools. List VMs first. Respect grants, check live state, reuse sessions, no host input or login requests. Stop on challenges. Verify live counts separately and release controls.');
  rules.push('Use Studio MCP only for board operations. Treat prior work as reference only.');
 }
 rules.push(direction(policy.autonomy));
 const goal=directorGoal(s,j);
 if(goal){
  rules.push('Use the Director goal and latest owner guidance over summaries and past reports. Draft checks never expand the request, scope or permissions. Refer to checks by ID and keep unassessed outcomes unknown.');
  data.push(['Director goal',goal]);
 }
 if(['director','collect','worker','custom'].includes(j.phase))rules.push('If blocked on an owner decision, call ask_owner once and end the turn.');
 if(!write&&policy.delivery){
  rules.push('Assign at least one implementer. Specify delivery per task, order writes sequentially and respect scope.');
  data.push(['Delivery and scope',policy.delivery,policy.sparse]);
 }
 switch(j.phase){
  case 'ask':
   if(write)rules.push('Edit only if asked. Do not delegate.',policy.access==='guarded'?'Routine edits merge after checks. Sensitive changes require review.':'Merge needs owner approval.');
   else if(!chat)rules.push('Delegate only on explicit request. Check existing agents first.');
   break;
  case 'route':
   rules.push('Return just a manager brief under 3000 characters with constraints and acceptance checks. No implementation.',host?'Inspect context as needed.':'Only read_attachment allowed.');
   break;
  case 'director':
   rules.push('Project manager. Call assign_work once successfully. Reuse exact roles. Choose few specialists, one task per role. Parallelize independent tasks, order dependencies and give each check one owner. Choose cost-effective models and effort per task. Reserve complex for genuine risks. End with a brief plan.');
   if(host)rules.push('Reserve disjoint outputs including artifacts. Omit outputs for shared builds, Git changes or uncertain scope.');
   else rules.push('Before planning only inspect attachments'+(guests?' or assigned VM status':'')+'.');
   data.push(['Max specialists',j.cap],['Existing roles',roster(s,j.pid)],['Budget (1 economical to 5 thorough)',policy.budget||3],['Models and efforts',catalog.map(m=>[m.id,m.efforts])]);
   break;
  case 'wrap':case 'collect':
   rules.push('Call collect_work first. No new assignments. Report verified results and any failures. Use recorded intervals for concurrency claims.');
   if(host)rules.push('Resolve gaps and verify independently.'+(j.phase==='collect'?' Call record_verification with checks, recovery for failures and blocked for unresolved criteria.':''));
   break;
  case 'rule':
   rules.push('Use only publish_handoff once with the supplied JSON, then summarize timing in one sentence.');
   data.push(['Timing',{start:j.sample,duration:5,cooldown:30}]);
   break;
  case 'check':
   rules.push('Use only read_handoff. Return only a JSON array of last cloaked second, expiry, last cooldown second and first ready second. Cooldown starts at expiry. Intervals exclude end.');
   break;
  default:{
   data.push(['Role',j.role]);
   const bounds=contract(j);
   if(bounds)data.push(['Reserved outputs',bounds]);
   if(j.source||s.parents(j.id).length)rules.push('Call read_handoff first.');
   if(after){rules.push('Call publish_handoff before finishing.');data.push(['Recipient',after])}
   rules.push('Read inbox before finishing.');
   if(policy.reuse&&!chat&&!j.thread&&!j.handover){
    const last=s.one("SELECT substr(result,1,480) AS report FROM jobs WHERE pid=? AND role=? AND archived=0 AND status IN ('completed','passed') AND id<>? AND length(result)>0 ORDER BY ended DESC LIMIT 1",j.pid,j.role,j.id);
    if(last)data.push(['Previous result (reference only)',last.report]);
   }
  }
 }
 return {instructions:rules.join(' '),details:(data.length?'\n\nStudio assignment data: '+JSON.stringify(data):'')+(chat?'':handover(s,j))};
}
