import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {open} from './store.mjs';
import {routeSpecialist} from './allocation.mjs';
import {history,saveEconomy,saveOutcome,recordWork} from './economy.mjs';
const sol='gpt-6.2-sol',astra='gpt-6.3-astra';
const catalog=[astra,sol].map(id=>({id,default:id===astra,efforts:['low','medium','high'],effort:'medium'}));
const policy={budget:2,max:'high',access:'full',assignment:{focus:'implementation',complexity:'standard'}};
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'economy-')),s=open(root),pid='lab';
 t.after(()=>{s.db.close();rmSync(root,{recursive:true,force:true})});
 const profile=()=>history(s,pid);
 const configure=(rates=[],trials=false,enabled=true)=>saveEconomy(s,pid,{rates,trials,enabled});
 const rate=(id,outcome,extraFixes=0)=>saveOutcome(s,s.job(id),{pid,outcome,extraFixes});
 const pick=(p=policy,models=catalog)=>routeSpecialist(models,p,'Engineer',profile());
 function add(model,tokens=1000,n=1,{ms=10000,attempt=0,p=policy,status='completed'}={}){
  let id;
  for(let i=0;i<n;i++){
   id=s.create(pid,'Engineer','Task','Brief',null,'worker',null,{model,effort:'medium',policy:JSON.stringify(p)});
   s.event(id,'turn','Working');
   s.q('UPDATE jobs SET status=?,attempt=?,ended=?,inputs=?,cached=100,outputs=10 WHERE id=?',status,attempt,Date.now(),tokens+100,id);
   recordWork(s,s.job(id),ms,{input_tokens:tokens+100,cached_input_tokens:100,output_tokens:10});
  }
  return id;
 }
 return {s,pid,add,profile,configure,rate,pick};
}
test('learning needs comparable supported results and respects budget, mode and overrides',t=>{
 const {add,pick,configure,s}=fixture(t);
 add(sol,1000,3);add(astra,500,2);
 assert.equal(pick().model,sol);
 add(astra,500);
 assert.equal(pick().model,astra);assert.match(pick().reason,/Project history/);
 assert.equal(pick(policy,[catalog[1]]).model,sol);
 assert.equal(pick({...policy,model:sol,effort:'high'}).effort,'high');
 assert.equal(pick({...policy,budget:1}).model,sol);
 assert.equal(pick({...policy,assignment:{...policy.assignment,focus:'verification'}}).model,sol);
 assert.equal(pick({...policy,access:'read'}).model,sol);
 assert.equal(history(s,s.addProject('Other')).rows.length,0);
 configure([],false,false);assert.equal(pick().model,sol);
});
test('slow, defective or repeatedly revised results cannot win by saving tokens',t=>{
 const {add,pick,rate,profile}=fixture(t);
 add(sol,1000,4);add(astra,400,3);
 const id=add(astra,400,1,{ms:40000});
 assert.equal(pick().model,sol);
 rate(id,'exclude');assert.equal(pick().model,astra);
 const flagged=add(astra,300);
 rate(flagged,'unusable');assert.equal(pick().model,sol);
 rate(flagged,'usable',2);assert.equal(pick().model,sol);
 assert.equal(profile().rows.find(x=>x.model===astra).fixes,2);
 rate(flagged,'usable',0);assert.equal(pick().model,astra);
 add(astra,300,1,{attempt:1});assert.equal(pick().model,sol);
});
test('per-model rates recompute past results and never mix proxy and priced units',t=>{
 const {add,configure,pick,profile}=fixture(t);
 add(sol,1000,3);add(astra,500,3);
 assert.equal(pick().model,astra);
 configure([[sol,1,0,4]]);assert.equal(pick().model,sol);
 configure([[sol,1,0,4],[astra,4,1,10]]);
 assert.equal(profile().rows.find(x=>x.model===sol).cost,1040);
 assert.equal(pick().model,sol);
 assert.throws(()=>configure([[sol,-1,0,4]]));
 assert.throws(()=>configure([[sol,1,0,4],[sol,2,0,4]]));
});
test('single outlier cannot cause a switch, and history has a rolling window',t=>{
 const {add,pick,profile}=fixture(t);
 add(sol,500,2);add(sol,10000);add(astra,600,3);
 assert.equal(pick().model,sol);
 add(sol,1000,20);
 assert.equal(profile().rows.find(x=>x.model===sol).n,20);
 assert.equal(pick().model,astra);
});
test('explicit opt-in can compare on real scoped work without duplicate dispatch',t=>{
 const {add,pick,configure,s}=fixture(t);
 add(sol,1000,3);assert.equal(pick().model,sol);
 configure([],true);assert.equal(pick().model,astra);assert.match(pick().reason,/comparison/);
 assert.equal(s.all('SELECT id FROM jobs').length,3);
 add(astra,500);assert.equal(pick().model,sol);
 const risk={...policy,assignment:{...policy.assignment,consumers:3}};
 add(sol,1000,3,{p:risk});assert.equal(pick(risk).model,sol);
});
test('sum only active model turns, exclude mixed efforts, cancellations and incomplete measurements',t=>{
 const {s,add,profile}=fixture(t);
 const id=add(sol);s.event(id,'turn','Revision');
 recordWork(s,s.job(id),125,{input_tokens:200,cached_input_tokens:80,output_tokens:10});
 assert.equal(profile().rows[0].ms,10125);
 s.event(id,'turn','Different effort');
 recordWork(s,{...s.job(id),effort:'low'},50,{input_tokens:100,cached_input_tokens:0,output_tokens:1});
 add(astra,500,1,{status:'cancelled'});
 add(astra,500,1,{status:'failed'});
 const incomplete=add(astra);
 s.event(incomplete,'turn','Missing usage');
 assert.deepEqual(profile().rows,[]);
});
test('historical plan recovery and test failures use recorded work time, not merge or queue waits',t=>{
 const {s,add,pid,profile}=fixture(t);
 const lead=s.create(pid,'Manager','Plan','Brief');
 s.q("UPDATE jobs SET plan=? WHERE id=?",JSON.stringify([{role:'Engineer',complexity:'standard',dependsOn:[]}]),lead);
 const id=add(sol,200,1,{status:'review',p:{access:'full'}});
 s.q('UPDATE jobs SET lead=?,meterTurns=0,workMs=0,ended=99999 WHERE id=?',lead,id);
 s.q("UPDATE events SET at=1000 WHERE job=? AND kind='turn'",id);
 s.q("INSERT INTO events(job,kind,at) VALUES(?,'test',3000)",id);
 s.q("INSERT INTO checks(id,pid,task,status) VALUES('c',?,?,'failed')",pid,id);
 const row=profile().rows[0];assert.equal(row.ms,2000);assert.equal(row.wins,0);assert.match(row.group,/engineer/);
});
