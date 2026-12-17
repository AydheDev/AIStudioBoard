import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,unlinkSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {setImmediate as later} from 'node:timers/promises';
import {open} from './store.mjs';
import {session,writerConflict,failureDetail,conflictText} from './session.mjs';
import {archive,archiveOutside,activeDirector,checkSteer,queueGuidance,guidance,recoveryContext} from './conversations.mjs';
import {fleet} from './fleet.mjs';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'conversations-')),s=open(dir);
 t.after(()=>{s.db.close();for(const file of readdirSync(dir))if(file.startsWith('studio.db'))unlinkSync(join(dir,file));rmdirSync(join(dir,'playground'));rmdirSync(dir)});
 const id=s.create('lab','Director','Test','Question',null,'ask');
 const state=status=>s.q('UPDATE jobs SET status=? WHERE id=?',status,id);
 return {s,id,state};
}
test('archive is local, reversible, preserves failed messages and excludes live assignments',t=>{
 const {s,id,state}=fixture(t);
 for(const status of ['approval','running','queued','waiting','paused']){
  state(status);assert.throws(()=>archive(s,id,true));
 }
 state('failed');
 archive(s,id,true);assert.equal(s.job(id).archived,1);assert.equal(s.job(id).brief,'Question');
 archive(s,id,false);assert.equal(s.job(id).archived,0);
});
test('hidden external sessions reappear on new activity and cannot be hidden while running',t=>{
 const {s}=fixture(t);let update,last;
 const f=fleet(s,null,m=>last=m,(_,publish)=>{update=publish;return ()=>{}});
 try{
  const r={id:'external',thread:'remote',title:'Observation',status:'completed',at:Date.now(),client:'Codex exec'};
  update([r],'');const row=last.tasks.find(x=>x.chat===r.thread);
  archiveOutside(s,row.key,true,f.rows());f.update();
  assert.ok(!last.tasks.find(x=>x.key===row.key));
  update([{...r,status:'running',at:r.at+10}],'');
  assert.ok(last.tasks.find(x=>x.key===row.key));
  assert.throws(()=>archiveOutside(s,row.key,true,f.rows()));
  assert.equal(f.busy(r.thread,r.at+20),false);assert.equal(f.busy(r.thread,r.at),true);
  archiveOutside(s,row.key,false,[]);assert.equal(s.all('SELECT * FROM hidden_sessions').length,0);
 }finally{f.close()}
});
test('steering is bound to the expected project, running assignment and turn',async t=>{
 const {s,id,state}=fixture(t);
 assert.equal(activeDirector(s,'lab').id,id);
 const runner={turnId:'t1',steer:async text=>text};
 state('running');
 for(const [p,turn] of [['other','t1'],['lab','t2']])assert.throws(()=>checkSteer(s,id,p,'hello',turn,runner));
 assert.equal(await checkSteer(s,id,'lab','correct it','t1',runner),'correct it');
 state('completed');assert.throws(()=>checkSteer(s,id,'lab','hello','t1',runner));
});
test('pending guidance targets one assignment and is consumed only on acknowledgement',t=>{
 const {s,id,state}=fixture(t);state('waiting');
 queueGuidance(s,id,'lab','a');queueGuidance(s,id,'lab','b');assert.equal(guidance(s,id),'a\nb');
 assert.throws(()=>queueGuidance(s,id,'other','c'));
 s.event(id,'guidanceReceived','OK');assert.equal(guidance(s,id),'');
 state('running');assert.throws(()=>queueGuidance(s,id,'lab','too late'));
});
test('suggestions remain editable text, validation cannot approve or dispatch work',t=>{
 const {s,id,state}=fixture(t);state('running');
 s.communicate(id,'suggest_replies',{replies:['Show tests','Show tests','Why?']});
 assert.deepEqual(JSON.parse(s.job(id).suggestions),['Show tests','Why?']);
 assert.throws(()=>s.communicate(id,'suggest_replies',{replies:['x'.repeat(131)]}));
 assert.equal(s.job(id).status,'running');assert.equal(s.all('SELECT * FROM jobs').length,1);
});
test('writer conflicts are identified separately from connectivity failures',()=>{
 assert.equal(writerConflict('thread/resume failed: thread abc already has an active writer (code -32600)'),true);
 assert.equal(writerConflict('unavailable network'),false);
});
test('app server sends turn/steer to one active turn and rejects further corrections after completion',async()=>{
 const child=new EventEmitter(),requests=[],events=[];
 child.stdin=new PassThrough();child.stdout=new PassThrough();child.exitCode=0;
 const send=m=>child.stdout.write(JSON.stringify(m)+'\n');
 child.stdin.on('data',line=>{
  const m=JSON.parse(line);requests.push(m);
  const result=({
   initialize:{},'config/read':{config:{mcp_servers:{studio:{command:'node',args:[]}}}},
   'thread/start':{thread:{id:'A'},sandbox:{type:'readOnly'},approvalPolicy:'never'},
   'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
   'turn/start':{turn:{id:'B'}},'turn/steer':{turnId:'B'}
  })[m.method];
  if(result)queueMicrotask(()=>send({id:m.id,result}));
 });
 const run=session(child,{model:'model',effort:'low'},'repo','start',e=>events.push(e));
 assert.equal(await run.steer('one correction'),'B');
 const req=requests.find(x=>x.method==='turn/steer');
 assert.equal(req.params.expectedTurnId,'B');assert.equal(req.params.threadId,'A');
 assert.equal(requests.filter(x=>x.method==='turn/start').length,1);
 send({method:'turn/completed',params:{threadId:'A',turn:{id:'old',status:'completed'}}});
 await later();assert.equal(run.turnId,'B');
 send({method:'turn/completed',params:{threadId:'A',turn:{id:'B',status:'completed'}}});
 await later();await assert.rejects(run.steer('too late'));child.emit('close',0);
 assert.equal(events.filter(e=>e.type==='turn.completed').length,1);
});
test('recovery copies only recent unarchived answers from the same chat and project',t=>{
 const {s,id}=fixture(t);
 const previous=s.create('lab','Director','Earlier','Why?',null,'ask');
 s.q("UPDATE jobs SET status='completed',thread='A',result='FOREST' WHERE id=?",previous);
 const old=s.create('lab','Director','Other','Other',null,'ask');
 s.q("UPDATE jobs SET status='completed',thread='B',result='SENSITIVE' WHERE id=?",old);
 const next=s.create('lab','Director','New','Repeat it',null,'ask',null,{follow:previous});
 const j={...s.job(next),thread:'A',saved:1};
 assert.match(recoveryContext(s,j),/FOREST/);
 assert.doesNotMatch(recoveryContext(s,j),/SENSITIVE/);
 assert.equal(recoveryContext(s,{...j,changes:'{}'}),null);
 assert.equal(recoveryContext(s,{...j,prior:'queued'}),null);
 assert.equal(recoveryContext(s,{...j,phase:'worker'}),null);
 archive(s,previous,true);assert.doesNotMatch(recoveryContext(s,j),/FOREST/);
 assert.equal(failureDetail('thread A already has an active writer','',0,false),conflictText);
 assert.match(failureDetail('authentication required','',0,false),/Sign in/);
 assert.match(failureDetail('rate limit','',0,false),/limit/);
 assert.doesNotMatch(failureDetail('secret credential abc','',-1,false),/secret/);
});
test('a writer lock can recover once at resume only, never after turn submission',async()=>{
 for(const scenario of ['locked','busy','quota','late','freshFailed']){
  const child=new EventEmitter(),requests=[],events=[];
  child.stdin=new PassThrough();child.stdout=new PassThrough();child.exitCode=0;
  const lock='thread A already has an active writer';
  child.stdin.on('data',line=>{
   const {id,method,params}=JSON.parse(line);requests.push({method,params});
   if(!id)return;
   const send=m=>queueMicrotask(()=>child.stdout.write(JSON.stringify(m)+'\n'));
   if(method==='thread/resume'&&scenario!=='late')return send({id,error:{message:scenario==='quota'?'rate limit':lock}});
   if(method==='thread/start'&&scenario==='freshFailed'||method==='turn/start'&&scenario==='late')return send({id,error:{message:lock}});
   const result=({
    initialize:{},'config/read':{config:{mcp_servers:{studio:{command:'node',args:[]}}}},
    'thread/start':{thread:{id:'C'},sandbox:{type:'readOnly'},approvalPolicy:'never'},
    'thread/resume':{thread:{id:'A'},sandbox:{type:'readOnly'},approvalPolicy:'never'},
    'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
    'turn/start':{turn:{id:'B'}}
   })[method];
   if(method==='turn/start')send({method:'turn/started',params:{threadId:'C',turn:{id:'B'}}});
   send({id,result});
   if(method==='turn/start')send({method:'turn/completed',params:{threadId:'C',turn:{id:'B',status:'completed'}}});
  });
  session(child,{saved:1,thread:'A',effort:'low'},'repo','request',e=>events.push(e),()=>scenario==='busy'?null:'context ');
  await later();child.emit('close',0);
  const count=m=>requests.filter(x=>x.method===m).length;
  assert.equal(count('thread/resume'),1);
  assert.equal(count('thread/start'),Number(['locked','freshFailed'].includes(scenario)));
  assert.equal(count('turn/start'),Number(['locked','late'].includes(scenario)));
  if(scenario==='locked'){
   assert.equal(requests.find(x=>x.method==='turn/start').params.input[0].text,'context request');
   assert.equal(events[0].recovered,true);
   assert.equal(events.at(-1).type,'turn.completed');
  }else assert.equal(events.at(-1).type,'turn.failed');
 }
});
