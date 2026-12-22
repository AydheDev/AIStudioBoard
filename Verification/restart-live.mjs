// Induce a runner and engine loss only in a new local test profile. The test
// stops its own engine tree, and never identifies processes by a name match.
import {execFileSync,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const root=mkdtempSync(join(tmpdir(),'studio-restart-')),profile=join(root,'profile');
const git=(...args)=>execFileSync('git',['-C',root,'-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{windowsHide:true});
git('init','-q');git('commit','-q','--allow-empty','-m','Fixture');
const marker=join(root,'start.txt');
let job,thread,step=0,app,done=false;
const deadline=setTimeout(()=>finish(Error('Recovery deadline')),300000);
function finish(err){
 if(done)return;
 done=true;clearTimeout(deadline);
 if(err){console.error(err);process.exitCode=1}
 if(app.exitCode===null)app.stdin.end();
}
function start(){
 const proc=app=spawn(process.execPath,['engine.cjs'],{windowsHide:true,env:{...process.env,STUDIO_BOARD_DATA:profile}});
 const send=body=>proc.stdin.write(JSON.stringify(body)+'\n');
 let ready=false,p,previous='';
 proc.stderr.on('data',d=>console.error(String(d).slice(-350)));
 proc.once('close',code=>{
  if(step===4&&!done){step=5;console.log('Test process exited',code,'reopening fixture');start()}
  else if(!done)finish(Error('Unexpected exit '+code));
 });
 createInterface({input:proc.stdout}).on('line',line=>{
  if(done||proc!==app||step===4)return;
  try{
   const m=JSON.parse(line);
   if(m.type==='problem')throw Error(m.message);
   if(m.type==='monitor'&&m.models.length)ready=true;
   if(m.type==='board')p=m.projects.find(x=>x.name==='Restart');
   if(!step){step++;send({type:'add',name:'Restart',folder:root})}
   if(step===1&&p){step++;send({type:'automation',pid:p.id,expected:null,path:root,confirmed:true,enabled:true})}
   if(step===2&&ready&&p?.runtime.enabled){
    step++;send({type:'new',kind:'ask',pid:p.id,delivery:'full',runtimeId:p.runtime.id,brief:'Test a crash checkpoint. Only work in the project root. If start.txt does not exist, use PowerShell to append one line START to start.txt and then wait 25 seconds. If the marker exists do not write to it or wait. Then create done.txt containing just DONE, verify both files and report. No other changes.'});
   }
   if(m.type!=='board'||!p)return;
   const j=m.jobs.find(x=>x.pid===p.id);
   if(!j)return;
   if(previous!==j.activity){console.log(j.status,j.activity||j.problem||'');previous=j.activity}
   if(!job&&j.liveTurn&&step===3){
    job=j.id;thread=j.thread;
    const poll=setInterval(()=>{
     if(done||proc.exitCode!==null){clearInterval(poll);return}
     if(!existsSync(marker))return;
     clearInterval(poll);step=4;
     console.log('Checkpoint written. Interrupting isolated test tree',proc.pid);
     try{execFileSync(join(process.env.SystemRoot,'System32','taskkill.exe'),['/T','/F','/PID',String(proc.pid)],{windowsHide:true,timeout:8000})}catch(e){finish(e)}
    },100);
   }
   if(['waiting','queued','running'].includes(j.status))return;
   assert.equal(step,5);assert.equal(j.id,job);assert.equal(j.thread,thread);assert.equal(j.status,'completed',j.problem);
   assert.ok(m.events.some(e=>e.job===job&&e.kind==='repair:ask'));
   assert.equal(readFileSync(marker,'utf8').trim(),'START');
   assert.equal(readFileSync(join(root,'done.txt'),'utf8').trim(),'DONE');
   console.log('PASS: continued same job and chat from saved checkpoint without duplicating marker');finish();
  }catch(e){finish(e)}
 });
}
start();
