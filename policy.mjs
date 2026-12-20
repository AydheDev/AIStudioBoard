import {autonomyLevels} from './autonomy.mjs';
import {execFileSync} from 'node:child_process';
import {resolve,join,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdirSync,existsSync,writeFileSync,readFileSync,readdirSync,unlinkSync,realpathSync} from 'node:fs';
import {root} from './store.mjs';
export const defaults={askModel:'',askEffort:'',askAccess:'read',budget:3,limit:2,cap:3,minutes:10,autonomy:'semi',model:'',effort:'',max:'high',retries:1,retention:12,columns:['Queue','Working','Review','Done'],background:false,notifications:true,availability:'reserved',start:'22:00',end:'06:00',days:[0,1,2,3,4,5,6],test:'',vmScript:'',vmCheck:'',vmSimulate:'',vmRun:'',vmAuto:false,sparse:'',target:'',writes:false,fullTest:false,reuse:true};
import {levels,choose,specialistPolicy,routeSpecialist} from './allocation.mjs';
export {choose};
export function validate(raw){
 const r={};
 for(const [k,v] of Object.entries(raw)){
  if(!Object.hasOwn(defaults,k))continue;
  const bounds={budget:[1,5],limit:[1,6],cap:[1,5],minutes:[1,90],retries:[0,3],retention:[1,90]}[k];
  if(bounds&&(!Number.isInteger(v)||v<bounds[0]||v>bounds[1]))throw Error('Invalid '+k);
  if(typeof defaults[k]!==typeof v||v===null)throw Error('Invalid '+k);
  if(k==='columns'&&(!Array.isArray(v)||v.length<2||v.length>8||new Set(v).size!==v.length||v.some(c=>typeof c!=='string'||!c.trim()||c.length>30)))throw Error('Choose 2–8 distinct column names.');
  if(k==='days'&&(!Array.isArray(v)||v.some(n=>!Number.isInteger(n)||n<0||n>6)))throw Error('Invalid schedule.');
  const spec={askAccess:['chat','read'],askEffort:['',...levels],max:levels,effort:['',...levels],autonomy:autonomyLevels.map(([id])=>id),availability:['reserved','available','scheduled','request']}[k];
  if(spec&&!spec.includes(v))throw Error('Invalid '+k);
  if(['start','end'].includes(k)&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw Error('Check the time window.');
  if(typeof v==='string'&&v.length>500)throw Error('Setting too long.');
  if(k==='test'&&v){
   let cmd;try{cmd=JSON.parse(v)}catch{}
   if(!Array.isArray(cmd)||!cmd[0]||cmd.some(x=>typeof x!=='string'||/[\r\n\0]/.test(x))||
    !(/^[a-zA-Z0-9_+-]+(?:\.exe)?$/i.test(cmd[0])||/^[A-Za-z]:[\\/].+\.exe$/i.test(cmd[0])))throw Error('Use an executable and arguments, for example ["node","--test"].');
  }
  r[k]=v;
 }
 return r;
}
// Keep request choices separate from saved project permissions and team routing.
export function requestAccess(m,p){
 const delivery=m.delivery||'read';
 if(delivery==='chat'||(m.kind==='ask'&&p.askAccess==='chat')){
  if(!['ask','goal'].includes(m.kind)||!['chat','read'].includes(delivery)||m.share||m.source||m.next)throw Error('Chat only cannot use files, external handoffs or ChatGPT fallback.');
  return 'chat';
 }
 if(delivery==='read')return 'read';
 if(delivery==='guarded'){
  if(m.type!=='new'||!['ask','goal'].includes(m.kind)||m.share||m.source||m.next||m.follow&&m.kind!=='ask')throw Error('Review risky changes requires a local Director request.');
  return 'guarded';
 }
 if(delivery==='full'){
  if(m.type!=='new'||!['ask','custom','goal'].includes(m.kind)||m.share||m.next)
   throw Error('Full access is limited to local project requests.');
  return 'full';
 }
 if(m.type!=='new'||!['ask','goal','custom'].includes(m.kind)||m.share||m.source||m.next||
   (m.follow&&m.kind!=='ask')||(m.kind==='ask'&&delivery!=='goal')||
   (m.kind==='goal'&&!['goal','milestone'].includes(delivery)))throw Error('Choose a local edit request with approval.');
 return m.kind==='custom'?'custom':'edit';
}
export function requestPolicy(settings,kind,overrides={}){
 const p={...settings,...validate(overrides),autonomy:settings.autonomy};
 if(kind==='ask')return {...p,budget:3,model:p.askModel||'',effort:p.askEffort||'',max:'persistent',writes:false};
 if(kind==='goal')return {...p,coordination:true,model:'',effort:'',max:'persistent'};
 return p;
}
export function inWindow(p,now=new Date()){
 if(p.availability!=='scheduled')return p.availability==='available';
 const t=now.toTimeString().slice(0,5),over=p.start>p.end;
 return p.days.includes(over&&t<p.end?(now.getDay()+6)%7:now.getDay())&&(over?t>=p.start||t<p.end:t>=p.start&&t<p.end);
}
export function git(path,args,extra={}){
 const {hooks=false,...options}=extra;
 return execFileSync('git',[...(hooks?[]:['-c','core.hooksPath=NUL']),'-c','core.fsmonitor=false','-C',path,...args],{encoding:'utf8',windowsHide:true,stdio:'pipe',timeout:30000,maxBuffer:8*1024*1024,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0'},...options}).trimEnd();
}
export function revision(path){
 try{
  if(!path||!isAbsolute(path)||path.startsWith('\\\\')||realpathSync(path).toLowerCase()!==realpathSync(git(path,['rev-parse','--show-toplevel'])).toLowerCase())throw Error();
  return git(path,['rev-parse','--verify','HEAD']);
 }catch{throw Error('Select the root of a local Git repository with at least one commit.')}
}
export function settings(s,home=root){
 const get=k=>JSON.parse(s.one('SELECT value FROM settings WHERE name=?','preferences:'+k)?.value||'{}');
 const read=k=>({...defaults,...get('all'),...get(k)});
 const put=(k,v)=>{
  if(k!=='all'&&!s.project(k))throw Error('Unknown project.');
  s.q('INSERT OR REPLACE INTO settings VALUES(?,?)','preferences:'+k,JSON.stringify(validate(v)));
 };
 const dir=pid=>join(home,'knowledge',pid);
 const files=pid=>existsSync(dir(pid))?readdirSync(dir(pid)).filter(n=>/^\d{13}-[\w-]+\.json$/.test(n)).sort().reverse():[];
 function snapshot(pid){
  const project=s.project(pid);if(!project)throw Error('Choose a project.');
  const records=s.all('SELECT * FROM memory WHERE pid=? ORDER BY created DESC',pid);
  const archive={format:1,project:project.name,records};
  mkdirSync(dir(pid),{recursive:true});
  writeFileSync(join(dir(pid),Date.now()+'-'+randomUUID()+'.json'),JSON.stringify(archive,null,2),{flag:'wx'});
  for(const name of files(pid).slice(read(pid).retention))unlinkSync(join(dir(pid),name));
 }
 function remember(pid,body,source='Owner'){
  if(!s.project(pid)||!body?.trim()||body.length>30000)throw Error('Check the project and note.');
  s.q('INSERT INTO memory VALUES(?,?,?,?,?)',randomUUID(),pid,body.trim(),source,Date.now());snapshot(pid);
 }
 function restore(pid,name){
  if(!s.project(pid)||!files(pid).includes(name))throw Error('Snapshot unavailable.');
  const a=JSON.parse(readFileSync(join(dir(pid),name),'utf8'));
  if(a.format!==1||!Array.isArray(a.records)||a.records.some(r=>r.pid!==pid||typeof r.body!=='string'||typeof r.source!=='string'))throw Error('Wrong project snapshot.');
  s.tx(()=>{for(const r of a.records)s.q('INSERT OR IGNORE INTO memory VALUES(?,?,?,?,?)',r.id,pid,r.body,r.source,r.created)});
  snapshot(pid);
 }
 function importNotes(pid,archive){
  const project=s.project(pid);
  if(!project||archive?.format!==1||archive.project!==project.name||!Array.isArray(archive.records)||archive.records.length>10000)
   throw Error('Choose a Studio Board backup with the same project name.');
  for(const r of archive.records){
   if(!r||typeof r.body!=='string'||!r.body.trim()||r.body.length>30000||!Number.isSafeInteger(r.created)||r.created<0||r.created>Date.now()+300000)
    throw Error('This backup contains invalid records.');
  }
  s.tx(()=>{for(const r of archive.records){
   if(!s.one('SELECT id FROM memory WHERE pid=? AND body=?',pid,r.body))
    s.q('INSERT INTO memory VALUES(?,?,?,?,?)',randomUUID(),pid,r.body,'Imported by owner',r.created);
  }});
  snapshot(pid);
 }
 function relay(id,pid,body){
  const from=s.job(id),to=s.project(pid);
  if(!from||!['completed','passed'].includes(from.status)||!to||pid===from.pid||typeof body!=='string'||!body.trim()||body.length>6000)
   throw Error('Select a completed result, a different project and an excerpt.');
  remember(pid,body,'Approved excerpt');
  s.event(id,'relay','Owner shared an edited excerpt with '+to.name);
 }
 return {get,read,put,files,remember,restore,snapshot,dir,importNotes,relay};
}
export function pinEffort(store,catalog,j,value){
 const policy=JSON.parse(j.policy||'{}');
 if(typeof value!=='string')throw Error('Choose a reasoning effort.');
 if(value)choose(catalog,{...defaults,...policy,model:j.model,effort:value});
 const key=j.thread||null;
 store.q("UPDATE jobs SET pin=?,normalEffort=coalesce(normalEffort,effort),effort=CASE WHEN status IN ('waiting','queued','paused') THEN coalesce(?,normalEffort,effort) ELSE effort END WHERE pid=? AND (id=? OR thread=?)",value||null,value||null,j.pid,j.id,key);
 store.event(j.id,'effort','Chat reasoning · '+(value||'automatic')+' · next turn');
}

// Keep this command deliberately separate from access, workspace and project settings.
export function agentPolicy(policy,j,raw){
 const {nextChoice,...rest}=policy;
 const change=validate({model:raw.model,effort:raw.effort,budget:raw.budget??policy.budget??3});
 return {...rest,...change,max:'persistent',...(j.phase==='ask'?{askModel:change.model,askEffort:change.effort}:{})};
}
export function adjustAgent(s,catalog,j,m,policy,profile){
 if(!j||j.archived||j.attempt!==m.attempt||j.phase!==m.phase||j.status!==m.status||
  ['desktop','sending','queued','responding','goalReview'].includes(j.bridge))throw Error('Assignment changed. Reopen model settings.');
 const {model,effort}=validate({model:m.values.model,effort:m.values.effort});
 if(m.index!==undefined){
  if(j.phase!=='director'||j.status!=='approval'||!Number.isInteger(m.index))throw Error('Review the current plan.');
  const tasks=JSON.parse(j.plan),task=tasks[m.index];
  if(!task||task.role!==m.role)throw Error('Review the current specialist.');
  const list=(policy.specialistOverrides||[]).filter(x=>x.index!==m.index);
  if(model||effort)list.push({index:m.index,role:task.role,model,effort});
  const updated={...policy,specialistOverrides:list};
  const target=specialistPolicy(updated,task,tasks);
  routeSpecialist(catalog,target,task.role,profile);
  s.q('UPDATE jobs SET policy=? WHERE id=?',JSON.stringify(updated),j.id);
  return;
 }
 const updated=agentPolicy(policy,j,m.values);
 const choice=updated.assignment?routeSpecialist(catalog,updated,j.role,profile):choose(catalog,updated,updated.coordination?'complex':'standard');
 if(['queued','waiting','paused'].includes(j.status)&&JSON.parse(j.changes||'null')?.stage!=='testing'){
  s.q('UPDATE jobs SET policy=?,model=?,effort=?,normalEffort=?,pin=NULL,reason=? WHERE id=?',JSON.stringify(updated),choice.model,choice.effort,choice.effort,choice.reason,j.id);
 }else{
  // Keep the original model and usage paired for work already in progress or measured.
  if(!['running','waiting','approval'].includes(j.status)&&!j.saved)throw Error('No saved agent chat.');
  const nextChoice={model,effort,budget:updated.budget,max:updated.max};
  s.q('UPDATE jobs SET policy=? WHERE id=?',JSON.stringify({...policy,nextChoice}),j.id);
 }
}
