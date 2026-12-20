import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {open} from './store.mjs';
import {changeAccess,grantFor} from './full-access.mjs';
import {registerGitTools,gitWorker,gitTarget,setGitAccess,gitAccess} from './project-git.mjs';

function fixture(t){
 const base=mkdtempSync(join(tmpdir(),'studio-git-')),folder=join(base,'project'),s=open(base);
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true}).trim();
 git('init','-q','-b','main',folder);
 const local=(...args)=>git('-C',folder,...args);
 local('-c','user.name=Test','-c','user.email=test@example.invalid','-c','core.hooksPath=NUL','commit','-q','--allow-empty','-m','test');
 local('config','user.name','Test');local('config','user.email','test@example.invalid');
 const expectedHead=local('rev-parse','HEAD');
 const pid=s.addProject('Test project',folder),p=s.project(pid);
 changeAccess(s,{pid,folder,enabled:true});
 const origin='https://github.com/example/fixture.git';
 local('remote','add','origin',origin);
 const policy=JSON.stringify({access:'full',grant:grantFor(s,p).id});
 const id=s.create(pid,'Tester','Branch','Test Git',null,'custom',null,{policy});
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const grant=(branches,push)=>setGitAccess(s,{pid,folder,branches,push,origin});
 const tools=(secret='session')=>{
  const obj={};registerGitTools({registerTool(name,_,cb){obj[name]=cb}},s,s.job(id),secret);return obj;
 };
 t.after(()=>{s.db.close();rmSync(base,{recursive:true,force:true,maxRetries:3})});
 return {s,pid,p,folder,grant,tools,local,expectedHead};
}
test('real branch creation and checkout through the authorized host queue',async t=>{
 const {s,grant,tools,local,expectedHead}=fixture(t);
 grant(true,false);
 const api=tools(),worker=gitWorker(s,()=> 'session');
 assert.ok(!api.git_push_branch);
 for(const branch of ['-bad','../bad','ref:other','a.lock','b..c']){
  assert.ok((await api.git_create_branch({branch,expectedHead})).isError);
 }
 const pending=api.git_create_branch({branch:'test/guest',checkout:true,expectedHead});worker.tick();
 const reply=await pending;assert.equal(reply.isError,false,reply.content[0].text);
 assert.equal(local('branch','--show-current'),'test/guest');
 const stale=api.git_create_branch({branch:'stale',expectedHead:'0'.repeat(40)});worker.tick();
 assert.match((await stale).content[0].text,/HEAD/);
});
test('push rejects unexpected destinations, changed grants and impersonation before networking',async t=>{
 const {s,pid,p,grant,tools,local,expectedHead}=fixture(t);
 grant(false,true);
 const api=tools(),args={branch:'main',expectedHead},worker=gitWorker(s,()=> 'session');
 assert.ok(!api.git_create_branch);
 const pending=tools('other').git_push_branch(args);worker.tick();assert.ok((await pending).isError);
 local('remote','set-url','origin','https://github.com/other/repo.git');
 const changed=api.git_push_branch(args);worker.tick();
 assert.match((await changed).content[0].text,/origin changed/);
 for(const url of ['file:///other','https://example.invalid/user/repo','https://user@github.com/test/repo']){
  local('remote','set-url','origin',url);
  assert.equal(gitTarget(s,pid),null);assert.throws(()=>grant(true,true));
 }
 grant(false,false);assert.ok((await api.git_push_branch(args)).isError);
 changeAccess(s,{pid,enabled:false});assert.equal(gitAccess(s,p),null);
});
test('independent commit permission preserves unrelated staged files and rejects directories and traversal',async t=>{
 const {s,pid,p,folder,tools,local,expectedHead}=fixture(t);
 setGitAccess(s,{pid,folder,branches:false,push:false,commits:true});
 const api=tools(),worker=gitWorker(s,()=> 'session');
 assert.deepEqual(Object.keys(api),['git_commit_files']);
 assert.equal(gitAccess(s,{...p,id:'other'}),null);
 writeFileSync(join(folder,'unrelated'),'pending');
 local('add','unrelated');
 writeFileSync(join(folder,'new.txt'),'selected');
 const commit=async files=>{
  const pending=api.git_commit_files({files,expectedHead,branch:'main',message:'Add selected file'});worker.tick();return pending;
 };
 for(const file of ['../a','C:/b','.git/config','*','./new.txt',':(glob)**'])assert.ok((await commit([file])).isError);
 const result=await commit(['new.txt']);
 assert.equal(result.isError,false,result.content[0].text);
 assert.equal(JSON.parse(result.content[0].text).commit,local('rev-parse','HEAD'));
 assert.equal(local('diff','--cached','--name-only'),'unrelated');
 assert.equal(local('ls-tree','--name-only','HEAD'),'new.txt');
});
test('simulated push receives only the owner-bound operation and exact commit',async t=>{
 const {s,grant,tools,expectedHead}=fixture(t);grant(false,true);
 const worker=gitWorker(s,()=> 'session',async(root,cfg,params)=>{
  assert.equal(cfg.account,'example');
  assert.equal(cfg.origin,'https://github.com/example/fixture.git');
  assert.deepEqual(params,{operation:'push',branch:'main',expectedHead});
  return 'simulated';
 });
 const pending=tools().git_push_branch({branch:'main',expectedHead});worker.tick();
 assert.equal((await pending).content[0].text,'simulated');
});
