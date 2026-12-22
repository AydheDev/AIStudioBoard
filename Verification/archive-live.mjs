// Packaged engine regression with a disposable profile and no model requests.
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,copyFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {projectView} from '../project-archive.mjs';
const folder=mkdtempSync(join(tmpdir(),'studio-old-game-')),id=randomUUID();
const dir=mkdtempSync(resolve('obj','archive-'));
const exe=join(dir,'Studio Board.exe');
copyFileSync(resolve('publish','Studio Board.exe'),exe);
writeFileSync(join(dir,'isolated-test.marker'),'');
const git=(...args)=>execFileSync('git',['-C',folder,'-c','user.name=Fixture','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{windowsHide:true});
git('init','-q');git('commit','-q','--allow-empty','-m','Fixture');
let pid;
for(const pass of ['archive','restore','verify']){
 const child=spawn(exe,['--verify-guest-engine',id],{windowsHide:true,stdio:['pipe','pipe','inherit']});
 const exit=once(child,'exit');
 const timer=setTimeout(()=>child.kill(),30000);
 const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
 async function next(test){
  while(true){
   const {value,done}=await lines.next();
   if(done)throw Error('Engine stopped unexpectedly');
   const m=JSON.parse(value);
   if(m.type==='problem')throw Error(m.message);
   if(test(m))return m;
  }
 }
 const board=()=>next(m=>m.type==='board');
 try{
  let state=await board();
  if(pass==='archive'){
   send({type:'add',folder,name:'Finished game'});
   state=await next(m=>m.type==='board'&&m.projects.some(p=>p.path===folder));
   pid=state.projects.find(p=>p.path===folder).id;
  }
  const check=hidden=>{
   assert.equal(state.projects.find(p=>p.id===pid).path,folder);
   assert.equal(state.archivedProjects.some(p=>p.id===pid),hidden);
   assert.equal(projectView(state).projects.some(p=>p.id===pid),!hidden);
   assert.ok(projectView(state).projects.some(p=>p.id==='lab'));
  };
  check(pass==='restore');
  if(pass!=='verify'){
   const hide=pass==='archive';
   send({type:'projectArchive',pid,hide});
   state=await next(m=>m.type==='board'&&m.archivedProjects.some(p=>p.id===pid)===hide);
   check(hide);
   await next(m=>m.type==='projectArchive'&&m.pid===pid&&m.hide===hide);
  }
  console.log('PASS packaged project '+pass);
 }finally{
  child.stdin.end('{"type":"shutdown"}\n');
  const [code]=await exit;
  clearTimeout(timer);
  assert.equal(code,0);
 }
}
