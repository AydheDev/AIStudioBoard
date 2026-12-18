import {testPath} from './integration.mjs';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {revision,git,inWindow} from './policy.mjs';
import {isAbsolute,join} from 'node:path';
import {realpathSync,existsSync} from 'node:fs';

export function command(text){
 const [app,...args]=JSON.parse(text);
 const file=app==='node'||app==='node.exe'?process.execPath:isAbsolute(app)?app:
   (process.env.PATH||'').split(';').filter(isAbsolute).map(x=>join(x,app.replace(/\.exe$/i,'')+'.exe')).find(existsSync);
 if(!file||!existsSync(file)||!file.toLowerCase().endsWith('.exe'))throw Error('Select a Windows executable on PATH or use an absolute path to an .exe.');
 return [realpathSync(file),...args];
}
const clean=path=>!git(path,['status','--porcelain','--untracked-files=normal','--ignore-submodules=none']);
export function killTree(child){
 if(!child.pid||child.exitCode!==null||child.signalCode!==null)return;
 try{execFileSync(join(process.env.SystemRoot,'System32','taskkill.exe'),['/T','/F','/PID',String(child.pid)],{timeout:2000,windowsHide:true,stdio:'ignore'})}
 catch{child.kill()}
}
export function launcher(s,prefs,alert=()=>{}){
 const {one,q,all,project}=s;
 let current=null,closing=false;
 q("UPDATE checks SET status='approval',details='Interrupted. Check the workspace before running again.' WHERE status='running'");
 function update(id,status,msg){
  q('UPDATE checks SET status=?,details=?,ended=? WHERE id=?',status,msg,['passed','failed','cancelled','review'].includes(status)?Date.now():null,id);
 }
 function enqueue(pid,task=null,candidate=null){
  const p=project(pid),cfg=prefs.read(pid);
  if(!p?.path||!cfg.test)throw Error('Choose a test executable in project Settings first.');
  const head=candidate?.commit||revision(p.path);
  if(!task&&!clean(p.path))throw Error('The checkout has changes. Commit or review them before queueing a test.');
  const id=randomUUID(),cmd=JSON.stringify(command(cfg.test));
  if(!task&&one("SELECT id FROM checks WHERE pid=? AND task IS NULL AND status IN ('queued','running','approval')",pid))throw Error('A test is already pending for this project.');
  q('INSERT INTO checks(id,pid,task,created,status,details,revision,command,attempt) VALUES(?,?,?,?,?,?,?,?,0)',id,pid,task,Date.now(),'queued','Waiting for an available slot.',head,cmd);
  if(!task)tick();return id;
 }
 function launch(c){
  const p=project(c.pid),cfg=prefs.read(c.pid);
  if(!p?.path||!cfg.test||c.command!==JSON.stringify(command(cfg.test)))throw Error('Test configuration changed. Queue a new check.');
  const cwd=c.task?testPath(s,cfg,c,true):p.path;
  if(c.revision!==revision(cwd)||!clean(cwd))throw Error('Workspace or commit changed. Review it and queue a new check.');
  const [app,...args]=JSON.parse(c.command),n=c.attempt+1,tag=c.revision.slice(0,8)+' · attempt '+n;
  const child=spawn(app,args,{cwd,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
  const token=current={child,reason:''};
  q("UPDATE checks SET status='running',attempt=?,details=? WHERE id=?",n,'Running · '+tag,c.id);
  let output='';
  const append=x=>{output=(output+x).slice(-3500)};
  child.stdout.setEncoding('utf8').on('data',append);child.stderr.setEncoding('utf8').on('data',append);
  const timer=setTimeout(()=>{token.reason='Timeout';killTree(child)},cfg.minutes*60000);
  child.on('error',()=>{token.reason='Process failed to start'});
  child.once('close',code=>{
   clearTimeout(timer);current=null;
   const log=output.replace(/\x1B\[[0-9;]*[A-Za-z]/g,'').replace(/((?:password|token|secret|api[_-]?key)\s*[:=]\s*|Bearer\s+)\S+/gi,'$1[hidden]').trim();
   let status='failed',detail=token.reason||'Exit '+code;
   if(closing){update(c.id,'approval','Interrupted. Check the workspace before running again.');return}
   if(token.reason==='Cancelled')status='cancelled';
   else try{
    if(c.task)testPath(s,prefs.read(c.pid),c);
    if(c.revision!==revision(cwd)||!clean(cwd)){status='review';detail+=' · Workspace changed during test'}
    else if(!token.reason&&code===0)status='passed';
    else if(!token.reason&&n<=cfg.retries&&cfg.availability!=='request'&&!c.manual){status='queued';detail+=' · Retry pending'}
   }catch{status='review';detail+=' · Cannot verify workspace'}
   update(c.id,status,tag+' · '+detail+'\n'+log);
   if(status!=='queued')alert('Test '+status,p.name);
  });
 }
 function tick(now=new Date()){
  if(closing||current)return;
  for(const c of all("SELECT * FROM checks WHERE status IN ('queued','approval') ORDER BY rowid")){
   const cfg=prefs.read(c.pid);
   if(c.status==='approval'||(c.task&&s.job(c.task)?.status==='paused'))continue;
   if(cfg.availability==='request'){update(c.id,'approval','Waiting for permission to run once.');continue}
   if(!inWindow(cfg,now))continue;
   try{launch(c);return}catch(e){update(c.id,'review',e.message);alert('Check test settings',project(c.pid)?.name||'Project')}
  }
 }
 function action(id,a){
  const c=one("SELECT * FROM checks WHERE id=? AND status IN ('queued','running','approval')",id);
  if(!c)throw Error('Check already finished.');
  if(a==='cancel'){
   if(c.status==='running'&&current){current.reason='Cancelled';killTree(current.child)}
   else update(id,'cancelled','Cancelled before start.');
  }else if(a==='run'&&c.status==='approval'){
   if(c.task&&s.job(c.task)?.status==='paused')throw Error('Resume this task first.');
   if(current)throw Error('Wait for the current test to finish.');
   if(prefs.read(c.pid).availability==='reserved')throw Error('The workspace is reserved. Change availability in Settings first.');
   try{launch({...c,manual:true})}catch(e){update(c.id,'review',e.message)}
  }else throw Error('Unavailable test action.');
 }
 return {enqueue,action,tick,busy:()=>!!current,close(){closing=true;if(current)killTree(current.child)}};
}
