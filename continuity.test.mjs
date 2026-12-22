import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {watchdog} from './watchdog.mjs';
import {canShare,contract,continuation,recover,reschedule,missingStep,temporary,retryInterrupted} from './continuity.mjs';
import {open,timingEvidence} from './store.mjs';
import {initializeTeam,bindMember} from './team.mjs';
import {specialistPolicy} from './allocation.mjs';
const base={access:'full',runtimeId:'test',autonomy:'auto'};
function worker(role,outputs){
 const task={role,outputs};
 return {role,pid:'game',phase:'worker',lead:'goal',policy:JSON.stringify(specialistPolicy(base,task,[task]))};
}
test('only independent sibling workers with disjoint reserved outputs share a checkout',()=>{
 const a=worker('Engine',['Source/Game','gen/foo.h']);
 assert.ok(canShare(a,worker('UI',['Source/Menu'])));
 assert.ok(canShare(a,worker('QA',[])));
 assert.ok(contract(a).includes('Source/Game'));
 for(const paths of [undefined,['source\\game\\code.cpp'],['Source'],['gen/FOO.h'],['.git/index'],['..\\source'],['C:\\'],['bin/*'],[''],['gen/foo.h.']])
  assert.equal(canShare(a,worker('Other',paths)),false,JSON.stringify(paths));
 for(const change of [{lead:'other'},{pid:'other'},{phase:'ask'},{role:'ENGINE'},{policy:'{}'}])
  assert.equal(canShare(a,{...worker('Other',[]),...change}),false);
});
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'studio-recovery-'));
 const s=open(dir);initializeTeam(s);
 const pid=s.addProject('Game',dir);
 const id=s.create(pid,'Mission Design','Test','Test',null,'worker',null,{policy:JSON.stringify(base)});
 const run=()=>s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 run();
 t.after(()=>{s.db.close();rmSync(dir,{recursive:true,force:true})});
 return {s,pid,id,run,job:()=>s.job(id)};
}
test('recover only owned, interrupted work, retain questions and never replay uncertain starts',t=>{
 const {s,id,job,run}=fixture(t);
 assert.equal(recover(s,job()),false);
 s.q("UPDATE jobs SET dispatched=0 WHERE id=?",id);
 assert.ok(recover(s,job()));run();
 s.q("UPDATE jobs SET dispatched=1,thread='chat',saved=1,runnerPid=? WHERE id=?",process.pid,id);
 assert.equal(recover(s,job()),false);
 s.q("UPDATE jobs SET liveTurn='turn',latest='Built' WHERE id=?",id);
 assert.equal(recover(s,job()),false);
 s.q("UPDATE jobs SET runnerPid=2147483646,question='Owner decision' WHERE id=?",id);
 assert.equal(recover(s,job()),false);
 s.q('UPDATE jobs SET question=NULL WHERE id=?',id);
 assert.ok(recover(s,job()));assert.match(continuation(s,job()),/Built/);
 assert.equal(job().thread,'chat');
 run();assert.ok(reschedule(s,job(),'Retry missing handoff',{repair:true}));
 run();assert.equal(reschedule(s,job(),'Exhausted',{repair:true}),false);
 assert.ok(temporary('stream disconnected'));assert.ok(!temporary('permission denied'));
});
test('a held writer can continue on a linked session without rebinding to the held writer',t=>{
 const {s,id,job,pid}=fixture(t);
 s.q("INSERT INTO team VALUES(?,'worker:mission design','busy')",pid);
 s.q("UPDATE jobs SET thread='busy',saved=1 WHERE id=?",id);
 assert.ok(reschedule(s,job(),'Writer unavailable',{fork:true,repair:true}));
 assert.equal(bindMember(s,job()).thread,null);
 assert.equal(job().handover,'busy');
 assert.equal(JSON.parse(job().policy).runtimeId,'test');
});
test('a saved plan is restored once and a failed task requires explicit recovery evidence',t=>{
 const {s,id,job}=fixture(t);
 s.q("UPDATE jobs SET phase='director',cap=2 WHERE id=?",id);
 s.communicate(id,'assign_work',{tasks:[{role:'Test',brief:'Run',title:'Test',dependsOn:[],outputs:[]}]});
 assert.ok(recover(s,job()));
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const [child]=s.expand(id,'Proceed');
 assert.throws(()=>s.expand(id,'Duplicate'));
 s.q("UPDATE jobs SET status='failed' WHERE id=?",child);
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const proof={outcome:'verified',evidence:'node test ran successfully'};
 assert.throws(()=>s.communicate(id,'record_verification',proof),/Collect/);
 s.communicate(id,'collect_work');
 assert.match(missingStep(s,job()),/record_verification/);
 assert.throws(()=>s.communicate(id,'record_verification',proof),/Resolve/);
 s.communicate(id,'record_verification',{...proof,recovery:'Repaired the broken fixture and repeated the test.'});
 assert.equal(missingStep(s,job()),'');
 assert.equal(JSON.parse(job().verification).outcome,'verified');
});
test('long builds survive. Quiet sessions get two independent checks and progress cancels stale probes',async()=>{
 let now=0,state='tool',stops=0;
 const session={progress:0,async health(){if(state==='offline')throw Error('offline');return state}};
 const w=watchdog(session,60000,()=>{},()=>stops++,()=>now);
 const tick=()=>{now+=61000;return w.check()};
 for(let i=0;i<100;i++)await tick();
 assert.equal(stops,0);
 state='offline';await tick();assert.equal(stops,0);
 state='thinking';await tick();state='offline';await tick();assert.equal(stops,0);
 const pending=tick();session.progress=now;await pending;assert.equal(stops,0);
 await tick();await tick();assert.equal(stops,1);
 await tick();assert.equal(stops,1);
});
test('a failed turn/start before acknowledgement cannot be automatically repeated',t=>{
 const {s,job}=fixture(t);
 const args={submitted:true,turnStarted:false,failed:true,errorMessage:'turn/start timed out'};
 assert.equal(retryInterrupted(s,job(),args),false);
 assert.equal(job().status,'running');
 assert.ok(retryInterrupted(s,job(),{...args,submitted:false,errorMessage:'initialize timed out'}));
 assert.equal(job().status,'waiting');
});
test('activity and live status probes both leave positive heartbeat evidence',async()=>{
 let clock=0;
 const session={progress:0,health:async()=> 'tool'},log=[];
 const w=watchdog(session,10,x=>log.push(x),assert.fail,()=>clock);
 clock=11;session.progress=9;await w.check();
 clock=22;await w.check();
 assert.match(log[0],/activity/);
 assert.match(log[1],/still running/);
});
test('overlap comes from completed turn pairs and excludes abandoned and touching intervals',()=>{
 const rows=[['turn',10,'start',40,'turn',50,'turnComplete',100],['turn',70,'turnComplete',115],['turn',115,'turnComplete',125]];
 const jobs=rows.map((_,id)=>({id,role:'R'+id}));
 const r=timingEvidence(jobs,id=>rows[id].flatMap((kind,i,x)=>i%2?[]:[{kind,at:x[i+1]}]));
 assert.deepEqual(r[0].turns,[{startMs:50,endMs:100}]);
 assert.deepEqual(r[1].overlappingTurns,[{role:'R0',ms:30}]);
 assert.deepEqual(r[2].overlappingTurns,[]);
});
