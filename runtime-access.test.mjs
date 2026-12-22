import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {automation,autonomousPolicy,configureAutomation,goalStatus,verifyRuntime} from './runtime-access.mjs';
import {directWriter,requireGrant} from './full-access.mjs';
import {settings,validate} from './policy.mjs';
import {session,sessionArgs} from './session.mjs';
import {open} from './store.mjs';
import {dispatch,deliverReport} from './execution.mjs';
import {specialistPolicy} from './allocation.mjs';
import {createAgents,projects} from './agent-api.mjs';
import {initializeTeam} from './team.mjs';

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'studio-access-test-')),s=open(dir);
 initializeTeam(s);
 t.after(()=>{s.db.close();rmSync(dir,{recursive:true,force:true})});
 const pid=s.addProject('Example',dir),p=s.project(pid);
 assert.equal(automation(s,p).enabled,false);
 configureAutomation(s,p,{path:dir,expected:null,enabled:true});
 const runtime=automation(s,p),policy=autonomousPolicy(s,p,{autonomy:'supervised'},runtime.id);
 return {s,pid,p,dir,runtime,policy};
}
test('permissions persist outside history, reject escalation, stale requests, moved roots and corrupt files',t=>{
 const {s,pid,p,dir,runtime,policy}=fixture(t);
 const reopened=open(dir);
 assert.deepEqual(automation(reopened,p),runtime);reopened.db.close();
 assert.equal(validate({runtimeId:runtime.id}).runtimeId,undefined);
 assert.throws(()=>requireGrant(s,p,{access:'full'}));
 assert.equal(requireGrant(s,p,policy).root,runtime.root);
 assert.throws(()=>requireGrant(s,{...p,path:tmpdir()},policy));
 assert.throws(()=>configureAutomation(s,p,{enabled:false,expected:null}));
 configureAutomation(s,p,{enabled:false,expected:runtime.id});
 assert.throws(()=>requireGrant(s,p,policy));
 configureAutomation(s,p,{path:dir,expected:null,enabled:true});
 assert.throws(()=>requireGrant(s,p,policy));
 writeFileSync(join(dir,'automation-'+pid+'.json'),'{');
 assert.equal(automation(s,p).enabled,false);
 assert.match(automation(s,p).issue,/folder/);
 assert.throws(()=>configureAutomation(s,s.project('lab'),{path:dir,expected:null,enabled:true}));
});
test('Director, manager, specialists and collection share a policy and finish with the same history',t=>{
 const {s,pid,policy}=fixture(t);
 const id=s.create(pid,'Studio Director','Goal','Deliver',null,'route',null,{cap:2,policy:JSON.stringify(policy)});
 s.q("UPDATE jobs SET saved=1,thread='main' WHERE id=?",id);
 const manager=dispatch(s,s.job(id),'Deliver');
 s.q("UPDATE jobs SET status='running' WHERE id=?",manager);
 s.communicate(manager,'assign_work',{tasks:[{role:'Implementer',title:'Build',brief:'Build',dependsOn:[]},{role:'Checker',title:'Verify',brief:'Verify',dependsOn:[1]}]});
 const ids=s.expand(manager,'Ready',(task,tasks)=>({policy:JSON.stringify(specialistPolicy(policy,task,tasks))}));
 assert.equal(s.parents(ids[1])[0].id,ids[0]);
 for(const child of ids){
  assert.equal(s.job(child).lead,manager);
  s.q("UPDATE jobs SET status='running' WHERE id=?",child);
  assert.equal(s.communicate(child,'agent_access').sandbox,'danger-full-access');
  s.q("UPDATE jobs SET status='completed',result='verified' WHERE id=?",child);
 }
 s.q("UPDATE jobs SET status='running' WHERE id=?",manager);
 assert.equal(s.communicate(manager,'collect_work').length,2);
 s.q("UPDATE jobs SET status='completed',result='done' WHERE id=?",manager);
 let report;
 assert.ok(deliverReport(s,s.job(id),(...args)=>report=args));
 assert.deepEqual(report,[id,'completed','','done']);
 assert.equal(s.job(id).thread,'main');assert.equal(s.job(manager).lead,id);
 assert.equal(goalStatus({policy:'{"access":"full"}'}),'approval');
});
test('autonomous implementation through API respects explicit read scope and role continuity',t=>{
 const {s,pid,policy}=fixture(t);
 settings(s).put(pid,{autonomy:'supervised'});
 const catalog=[{id:'qa-sol',default:true,efforts:['low','medium','high'],effort:'medium'}];
 const task={key:'build',role:'Builder',title:'Build',brief:'Make changes',delivery:'goal'};
 assert.equal(projects(s).find(p=>p.project_id===pid).autonomous,true);
 execFileSync('git',['init','--quiet',s.dir],{windowsHide:true});
 const git=(...args)=>execFileSync('git',['-C',s.dir,'-c','user.email=fixture@example.invalid','-c','user.name=Fixture','-c','commit.gpgsign=false',...args],{windowsHide:true});
 git('commit','--quiet','--allow-empty','-m','fixture');
 const read=createAgents(s,pid,[{...task,role:'Review',key:'read',delivery:'read'}],catalog).assignments[0];
 assert.equal(read.status,'paused');
 assert.equal(directWriter(s.job(read.id)),false);
 const built=createAgents(s,pid,[task],catalog).assignments[0];
 assert.equal(built.status,'queued');
 assert.equal(JSON.parse(s.job(built.id).policy).runtimeId,policy.runtimeId);
 const director=s.create(pid,'Director','Ask','Ask',null,'ask',null,{policy:JSON.stringify(policy)});
 s.q("UPDATE jobs SET status='running' WHERE id=?",director);
 const internal=createAgents(s,pid,[{...task,key:'fix',role:'Fixer'}],catalog,director).assignments[0];
 assert.equal(JSON.parse(s.job(internal.id).policy).runtimeId,policy.runtimeId);
});
test('every role starts and resumes with the same CLI, thread and turn permissions',async()=>{
 const policy=JSON.stringify({access:'full',runtimeId:'snapshot'});
 const args=sessionArgs('test','engine.cjs','data',false,true,true);
 assert.ok(args.includes('sandbox_mode="danger-full-access"')&&args.includes('approval_policy="never"'));
 assert.ok(args.includes('web_search="live"'));
 assert.throws(()=>verifyRuntime({sandbox:{type:'readOnly'},approvalPolicy:'never'},{type:'dangerFullAccess'}),/mismatch/);
 for(const phase of ['ask','custom','route','director','worker','collect','wrap']){
  const saved=['ask','worker','collect','wrap'].includes(phase);
  const j={phase,saved,thread:saved?'original':null,policy};
  assert.ok(directWriter(j));
  const child=new EventEmitter(),requests=[];
  child.stdin=new PassThrough();child.stdout=new PassThrough();child.exitCode=0;
  child.stdin.on('data',line=>{
   const m=JSON.parse(line);requests.push(m);
   const result=({
    initialize:{},'config/read':{config:{mcp_servers:{studio:{command:'node',args:[]}}}},
    [saved?'thread/resume':'thread/start']:{thread:{id:'original'},sandbox:{type:'dangerFullAccess'},approvalPolicy:'never'},
    'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
    'turn/start':{turn:{id:'turn'}},'turn/steer':{turnId:'turn'}
   })[m.method];
   if(result)queueMicrotask(()=>child.stdout.write(JSON.stringify({id:m.id,result})+'\n'));
  });
  const runner=session(child,j,tmpdir(),'test',()=>{});
  await runner.steer('verify');
  const thread=requests.find(r=>r.method.startsWith('thread/')).params;
  assert.equal(thread.sandbox,'danger-full-access');
  if(saved)assert.equal(thread.threadId,'original');
  const turn=requests.find(r=>r.method==='turn/start').params;
  assert.deepEqual(turn.sandboxPolicy,{type:'dangerFullAccess'});
  assert.equal(turn.approvalPolicy,'never');
  child.emit('close',0);
 }
});
