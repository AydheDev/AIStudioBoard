import {findPowerShell,vmPlan} from './vm-tests.mjs';
import {testPath} from './integration.mjs';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {revision,git,inWindow} from './policy.mjs';
import {isAbsolute,join} from 'node:path';
import {realpathSync,existsSync} from 'node:fs';

export function command(text){
 const [app,...args]=JSON.parse(text);
 const file=app==='node'||app==='node.exe'?process.execPath:isAbsolute(app)?app:
   /^pwsh(?:\.exe)?$/i.test(app)?findPowerShell():
   (process.env.PATH||'').split(';').filter(isAbsolute).map(x=>join(x,app.replace(/\.exe$/i,'')+'.exe')).find(existsSync);
 if(!file||!existsSync(file)||!file.toLowerCase().endsWith('.exe'))throw Error('Select a Windows executable on PATH or use an absolute path to an .exe.');
 return [realpathSync(file),...args];
}
// Legacy queue entries hold a single argv array. VM entries retain the full
// staged command, including a fingerprint of the trusted local adapter.
function queuedCommand(cfg,mode){
 if(mode)return JSON.stringify(vmPlan(cfg,mode));
 if(!cfg.test)throw Error('Choose a test executable in project Settings first.');
 const argv=command(cfg.test);
 if(!cfg.vmAuto)return JSON.stringify(argv);
 const plan=vmPlan(cfg,'dispatch');
 plan.mode='automatic';
 plan.stages.unshift({label:'Project tests',argv});
 return JSON.stringify(plan);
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
 q("UPDATE checks SET status='review',details='VM run interrupted. Check guest state before starting another run.' WHERE status='running' AND command LIKE '{%'");
 q("UPDATE checks SET status='approval',details='Interrupted. Check the workspace before running again.' WHERE status='running'");
 function update(id,status,msg){
  q('UPDATE checks SET status=?,details=?,ended=? WHERE id=?',status,msg,['passed','failed','cancelled','review'].includes(status)?Date.now():null,id);
 }
 function enqueue(pid,task=null,candidate=null,mode=null){
  const p=project(pid),cfg=prefs.read(pid);
  if(!p?.path)throw Error('Connect a Git repository in project Settings first.');
  if(mode&&task)throw Error('VM checks cannot replace candidate tests.');
  const head=candidate?.commit||revision(p.path);
  if(!task&&!clean(p.path))throw Error('The checkout has changes. Commit or review them before queueing a test.');
  const id=randomUUID(),cmd=queuedCommand(cfg,mode);
  if(!task&&one("SELECT id FROM checks WHERE pid=? AND task IS NULL AND status IN ('queued','running','approval')",pid))throw Error('A test is already pending for this project.');
  q('INSERT INTO checks(id,pid,task,created,status,details,revision,command,attempt) VALUES(?,?,?,?,?,?,?,?,0)',id,pid,task,Date.now(),'queued','Waiting for an available slot.',head,cmd);
  if(!task)tick();return id;
 }
 function launch(c){
  const p=project(c.pid),cfg=prefs.read(c.pid);
  const saved=JSON.parse(c.command),vm=!Array.isArray(saved);
  const mode=vm&&saved.mode!=='automatic'?saved.mode:null;
  const stages=vm?saved.stages:[{argv:saved}];
  const cwd=c.task?testPath(s,cfg,c,true):p.path;
  function verify(){
   const now=prefs.read(c.pid);
   if(!p?.path||c.command!==queuedCommand(now,mode))throw Error('Test configuration changed. Queue a new check.');
   if(c.task)testPath(s,now,c);
   if(c.revision!==revision(cwd)||!clean(cwd))throw Error('Workspace or commit changed. Review it and queue a new check.');
  }
  verify();
  const n=c.attempt+1,tag=c.revision.slice(0,8)+' · attempt '+n;
  const token={child:null,reason:''};
  let output='',timer;
  const append=x=>{output=(output+x).slice(-3500)};
  function finish(status,detail){
   clearTimeout(timer);current=null;
   const log=output.replace(/\x1B\[[0-9;]*[A-Za-z]/g,'').replace(/((?:password|token|secret|api[_-]?key)\s*[:=]\s*|Bearer\s+)\S+/gi,'$1[hidden]').trim();
   update(c.id,status,tag+' · '+detail+'\n'+log);
   if(status!=='queued')alert('Test '+status,p.name);
  }
  function runStage(index){
   const {argv:[app,...args],label}=stages[index];
   const step=label?label+' · ':'';
   const env=label&&label!=='Project tests'?{...process.env,STUDIO_TEST_REVISION:c.revision,STUDIO_TEST_ID:c.id,STUDIO_TEST_ROOT:cwd}:process.env;
   const child=spawn(app,args,{cwd,env,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
   token.child=child;current=token;
   q("UPDATE checks SET status='running',attempt=?,details=? WHERE id=?",n,'Running · '+step+tag,c.id);
   if(label)append('\n'+label+'\n');
   child.stdout.setEncoding('utf8').on('data',append);child.stderr.setEncoding('utf8').on('data',append);
   child.on('error',()=>{token.reason='Process failed to start'});
   child.once('close',code=>{
    const detail=step+(token.reason||'Exit '+code);
    if(closing)return finish(vm?'review':'approval','Interrupted. Check the workspace before running again.');
    if(token.reason==='Cancelled')return finish('cancelled',detail);
    try{verify()}catch(e){return finish('review',detail+' · '+e.message)}
    if(token.reason||code!==0){
     // Dispatch can have side effects even when the worker exits with an error.
     const retry=!vm&&!token.reason&&n<=cfg.retries&&cfg.availability!=='request'&&!c.manual;
     return finish(retry?'queued':'failed',detail+(retry?' · Retry pending':''));
    }
    if(index+1===stages.length)return finish('passed',detail);
    try{runStage(index+1)}catch{finish('review','Could not start the next test stage.')}
   });
  }
  runStage(0);
  timer=setTimeout(()=>{token.reason='Timeout';killTree(token.child)},cfg.minutes*60000);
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
