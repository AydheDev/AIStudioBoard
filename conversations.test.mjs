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
import {requestChanges,archive,archiveOutside,activeDirector,checkSteer,queueGuidance,guidance} from './conversations.mjs';
import {sharedChat,mayRelay,relayed,sharedInput,desktopTurns} from './shared.mjs';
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
   'thread/inject_items':{},'thread/start':{thread:{id:'A'},sandbox:{type:'readOnly'},approvalPolicy:'never'},
   'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
   'turn/start':{turn:{id:'B'}},'turn/steer':{turnId:'B'}
  })[m.method];
  if(result)queueMicrotask(()=>send({id:m.id,result}));
 });
 const parts=[{type:'text',text:'file contents',text_elements:[]}];
 const run=session(child,{id:'example',instructions:'Local turn only',model:'model',effort:'low',attachmentInput:parts},'repo','start',e=>events.push(e));
 assert.equal(await run.steer('one correction',parts),'B');
 const req=requests.find(x=>x.method==='turn/steer');
 assert.deepEqual(req.params.input.slice(1),parts);
 const turn=requests.find(x=>x.method==='turn/start').params;
 assert.equal(turn.clientUserMessageId,'example');
 assert.equal(turn.input[0].text,'start');
 assert.deepEqual(turn.input.slice(1),parts);
 assert.deepEqual(requests.find(x=>x.method==='thread/inject_items').params.items,[{type:'message',role:'developer',content:[{type:'input_text',text:'Local turn only'}]}]);
 assert.equal(req.params.expectedTurnId,'B');assert.equal(req.params.threadId,'A');
 assert.equal(requests.filter(x=>x.method==='turn/start').length,1);
 send({method:'turn/completed',params:{threadId:'A',turn:{id:'old',status:'completed'}}});
 await later();assert.equal(run.turnId,'B');
 send({method:'turn/completed',params:{threadId:'A',turn:{id:'B',status:'completed'}}});
 await later();await assert.rejects(run.steer('too late'));child.emit('close',0);
 assert.equal(events.filter(e=>e.type==='turn.completed').length,1);
});
test('failure messages identify the stage without disclosing arbitrary output',()=>{
 assert.equal(failureDetail('thread A already has an active writer','',0,false),conflictText);
 assert.match(failureDetail('authentication required','',0,false),/Sign in/);
 assert.match(failureDetail('rate limit','',0,false),/limit/);
 assert.doesNotMatch(failureDetail('secret credential abc','',-1,false),/secret/);
});
test('a locked or unavailable chat never creates a new thread or resubmits an uncertain turn',async()=>{
 for(const scenario of ['locked','quota','late','missing']){
  const child=new EventEmitter(),requests=[],events=[];
  child.stdin=new PassThrough();child.stdout=new PassThrough();child.exitCode=0;
  const lock='thread A already has an active writer';
  child.stdin.on('data',line=>{
   const {id,method,params}=JSON.parse(line);requests.push({method,params});
   if(!id)return;
   const send=m=>queueMicrotask(()=>child.stdout.write(JSON.stringify(m)+'\n'));
   if(method==='thread/resume'&&scenario!=='late')return send({id,error:{message:scenario==='quota'?'rate limit':lock}});
   if(method==='turn/start'&&scenario==='late')return send({id,error:{message:lock}});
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
  session(child,{saved:1,thread:scenario==='missing'?null:'A',follow:'prior',effort:'low'},'repo','request',e=>events.push(e));
  await later();child.emit('close',0);
  const count=m=>requests.filter(x=>x.method===m).length;
  assert.equal(count('thread/resume'),Number(scenario!=='missing'));
  assert.equal(count('thread/start'),0);
  assert.equal(count('turn/start'),Number(scenario==='late'));
  assert.equal(events.some(x=>x.type==='thread.locked'),scenario==='locked');
  assert.equal(events.at(-1).type,'turn.failed');
 }
});
function sharedFixture(t){
 const {s,id}=fixture(t);
 s.q("UPDATE jobs SET thread='original',saved=1,status='completed' WHERE id=?",id);
 const next=s.create('lab','Director','Reply','My follow-up',null,'ask',null,{follow:id});
 s.q("UPDATE jobs SET started=?,thread='original',saved=1,status='running',bridge='allowed' WHERE id=?",Date.now(),next);
 const job=()=>s.job(next),pending=[],requests=[],turns=[];
 const rpc=async(method,params)=>{
  assert.equal(params.threadId,'original');
  requests.push(method);
  if(method==='thread/queue/add'){
   assert.equal(params.input[0].text,'My follow-up');
   assert.match(params.input[1].text,/project lab\].*studio_board_create_agents.*Do not use Computer Use/);
   assert.equal(sharedInput({phase:'custom',brief:'test'}).length,1);
   assert.equal(params.clientUserMessageId,next);
   const item={id:'receipt',clientUserMessageId:next};pending.push(item);return {queuedSubmission:item};
  }
  if(method==='thread/queue/list')return {data:pending};
  if(method==='thread/queue/delete'){
   assert.equal(params.queuedSubmissionId,'receipt');pending.pop();return {deleted:true};
  }
  if(method==='thread/turns/list')return {data:turns};
  throw Error('unexpected method');
 };
 const connect=(fn=rpc)=>sharedChat(s,fn,(id,status,problem,result)=>s.q('UPDATE jobs SET status=?,problem=?,result=? WHERE id=?',status,problem,result,id),()=>{},()=>false);
 return {s,job,connect,requests,pending,turns,rpc};
}
test('queue uses the saved thread and matches only its own completed turn after restart',async t=>{
 const {job,connect,requests,pending,turns}=sharedFixture(t);
 const initial=job();
 for(const patch of [{changes:'{}'},{lead:'parent'},{phase:'worker'},{saved:0},{prior:'queued'}])assert.equal(mayRelay({...initial,...patch}),false);
 await assert.rejects(connect().send({...initial,bridge:null}));
 await connect().send(initial);
 assert.ok(relayed(job()));
 const link=connect();await link.observe(job());
 await assert.rejects(link.send(job()));
 assert.equal(job().bridge,'queued');pending.pop();
 turns.push({status:'completed',items:[{type:'userMessage',clientId:'wrong'},{type:'agentMessage',text:'Wrong reply'}]});
 await link.observe(job());assert.equal(job().status,'waiting');
 const turn={status:'interrupted',items:[{type:'userMessage',clientId:job().id}]};
 turns.push(turn);await link.observe(job());assert.equal(job().bridge,'responding');
 turn.status='completed';turn.items.push({type:'agentMessage',text:'Correct reply'});
 await link.observe(job());assert.equal(job().result,'Correct reply');assert.equal(job().thread,'original');
 assert.equal(requests.filter(m=>m==='thread/queue/add').length,1);
});
test('withdraw only deletes a pending submission matching this assignment',async t=>{
 const {job,connect,pending}=sharedFixture(t);
 const link=connect();await link.send(job());
 const own=pending.pop();pending.push({id:'other',clientUserMessageId:'another'});
 await assert.rejects(link.withdraw(job()));
 pending.push(own);await link.withdraw(job());assert.equal(job().status,'cancelled');assert.equal(pending[0].id,'other');
});
import {initializeTeam,openedChat,bindMember,occupied} from './team.mjs';
import {savedGoal,replaceSavedGoal} from './execution.mjs';
import {saveFiles,validateFiles} from './attachments.mjs';
import {recoverable} from './shared.mjs';
async function recoveryFixture(t){
 const f=sharedFixture(t);
 initializeTeam(f.s);
 const {id,pid,thread}=f.job();
 const link=f.connect();
 await link.send(f.job());
 return {...f,link,m:{id,pid,thread}};
}
test('withdraw exactly one Desktop submission and preserve a normal message for explicit delegation',async t=>{
 const {s,link,m,job,pending,requests}=await recoveryFixture(t);
 s.event(m.id,'guidance','Include the regression case');
 saveFiles(s,m.id,validateFiles([{kind:'text',name:'scope.md',body:'Local brief',context:'Use this note'}]));
 pending.unshift({id:'unrelated',clientUserMessageId:'another'});
 assert.ok(recoverable(job()));
 await assert.rejects(link.recover({...m,thread:'wrong'}));
 await assert.rejects(link.recover({...m,pid:'wrong'}));
 await link.recover(m);
 assert.deepEqual(pending.map(x=>x.id),['unrelated']);
 assert.equal(job().bridge,'goalReview');assert.equal(job().status,'review');
 assert.equal(s.children(m.id).length,0);
 const draft=savedGoal(s,m.id,m.pid,m.thread);
 assert.equal(draft.brief,'My follow-up\n\nAdditional guidance\nInclude the regression case');
 assert.equal(draft.files[0].context,'Use this note');
 assert.equal(draft.files[0].body,'Local brief');
 await assert.rejects(link.recover(m));
 assert.equal(requests.filter(x=>x==='thread/queue/delete').length,1);
 assert.equal(requests.filter(x=>x==='thread/queue/add').length,1);
 const goal={recovery:m,kind:'goal',pid:m.pid};
 s.tx(()=>replaceSavedGoal(s,goal));
 assert.throws(()=>s.tx(()=>replaceSavedGoal(s,goal)));
});
test('a withdrawn legacy message with a checked receipt can be recovered, with no second send',async t=>{
 const {s,m,job,pending,requests,link}=await recoveryFixture(t);
 pending.length=0;s.q('UPDATE jobs SET started=? WHERE id=?',Date.now()-130000,m.id);
 await link.observe(job());
 assert.equal(job().status,'review');assert.equal(job().bridge,'checked');
 await link.recover(m);
 assert.equal(savedGoal(s,m.id,m.pid,m.thread).brief,'My follow-up');
 assert.equal(requests.filter(x=>x==='thread/queue/add').length,1);
 assert.ok(!requests.includes('thread/queue/delete'));
});
test('long conversations stop scanning at turns older than the submission',async t=>{
 const {connect,m,job,rpc}=await recoveryFixture(t);
 let pages=0;
 const link=connect(async(method,p)=>{
  if(method!=='thread/turns/list')return rpc(method,p);
  pages++;
  return {data:[{startedAt:Math.floor(job().started/1000)-600}],nextCursor:String(pages)};
 });
 await link.recover(m);
 assert.equal(pages,1);assert.equal(job().bridge,'goalReview');
});
test('Desktop pickup resumes observation and can never be recovered after losing history',async t=>{
 const {link,m,job,pending,turns,s}=await recoveryFixture(t);
 const started={status:'inProgress',items:[{type:'userMessage',clientId:m.id}]};
 turns.push(started);
 await assert.rejects(link.recover(m),/already picked up/);
 assert.equal(pending.length,1);assert.equal(job().bridge,'responding');
 pending.pop();turns.pop();
 s.q('UPDATE jobs SET started=? WHERE id=?',Date.now()-130000,m.id);
 await link.observe(job());
 assert.equal(job().status,'review');assert.equal(recoverable(job()),false);
 await assert.rejects(link.recover(m));
});
test('lost delete, stale UI and concurrent pickup cannot duplicate a request',async t=>{
 const {m,job,pending,turns,connect,rpc}=await recoveryFixture(t);
 const started={status:'inProgress',items:[{type:'userMessage',clientId:m.id}]};
 const race=connect(async(method,p)=>{
  if(method==='thread/queue/delete'){pending.pop();turns.push(started);return {deleted:false}}
  return rpc(method,p);
 });
 await assert.rejects(race.recover(m),/not confirmed/);
 await race.observe(job());assert.equal(job().bridge,'responding');
 await assert.rejects(race.recover(m));assert.equal(recoverable(job()),false);
 started.status='completed';started.items.push({type:'agentMessage',text:'Sent once'});
 await race.observe(job());assert.equal(job().result,'Sent once');
});
test('a failed Desktop connection stops blocking after the delivery timeout and still requires rechecking',async t=>{
 const {s,m,job,connect,link,pending}=await recoveryFixture(t);
 const offline=connect(async()=>{throw Error('offline')});
 s.q('UPDATE jobs SET started=? WHERE id=?',Date.now()-130000,m.id);
 await offline.observe(job());assert.equal(job().status,'review');assert.equal(job().bridge,'checked');
 await assert.rejects(offline.recover(m),/Cannot verify/);
 assert.equal(pending.length,1);
 await link.recover(m);assert.equal(job().bridge,'goalReview');assert.equal(pending.length,0);
});
test('recovery serializes against the queue monitor and concurrent clicks',async t=>{
 const {m,job,connect,rpc,requests}=await recoveryFixture(t);
 let unblock;
 const wait=new Promise(resolve=>{unblock=resolve});
 const link=connect(async(method,p)=>{await wait;return rpc(method,p)});
 const poll=link.observe(job());
 const results=Promise.allSettled([link.recover(m),link.recover(m)]);
 unblock();await poll;
 assert.equal((await results).filter(x=>x.status==='fulfilled').length,1);
 assert.equal(requests.filter(x=>x==='thread/queue/delete').length,1);
 assert.equal(job().bridge,'goalReview');
});
test('a different Director thread and a fresh chat are not blocked by a queued Desktop request',async t=>{
 const {s,job}=await recoveryFixture(t);
 const next={...job(),id:'new'};
 assert.equal(occupied(s,next),true);
 assert.equal(occupied(s,{...next,thread:'new-thread'}),false);
 assert.equal(occupied(s,{...next,freshChat:1,thread:null}),false);
});
test('recover a local writer wait without a Desktop call or another retry',async t=>{
 const {s,job,connect,requests}=sharedFixture(t);initializeTeam(s);
 s.q("UPDATE jobs SET bridge=NULL,status='waiting',retryAt=1,lockCount=1 WHERE id=?",job().id);
 await connect().recover(job());
 assert.equal(job().retryAt,null);assert.equal(job().bridge,'goalReview');
 assert.deepEqual(requests,[]);
});

test('lost acknowledgements trigger observation only, never a second submission',async t=>{
 const {job,connect,requests,rpc}=sharedFixture(t);
 await connect(async(...args)=>{await rpc(...args);throw Error('transport stopped')}).send(job());
 assert.equal(job().bridge,'sending');await connect().observe(job());assert.equal(job().bridge,'queued');
 assert.equal(requests.filter(m=>m==='thread/queue/add').length,1);
});

test('Director routing allows planning without plugin access and keeps agent creation explicit',()=>{
 const [question,note]=sharedInput({phase:'ask',brief:'What remains to decide?',pid:'lab'});
 assert.equal(question.text,'What remains to decide?');
 assert.match(note.text,/ordinary replies never require/);
 assert.match(note.text,/only for explicitly requested missing assignments/);
 assert.doesNotMatch(note.text,/reload and stop/);
});
test('desktop history omits local turns, relay notes, environment and tool calls',()=>{
 const msg=(text,clientId)=>({type:'userMessage',clientId,content:[{type:'text',text}]});
 const turn=(id,...items)=>({id,startedAt:id,status:'completed',items});
 const raw=[turn(5,msg('Last')),turn(4,msg('local','mine')),turn(3,msg('[Studio Board Director routing for project lab]')),
  turn(2,msg('<environment_context>private'),msg('First'),{type:'commandExecution',text:'internal'},{type:'agentMessage',text:'Visible'}),
  turn(1,msg('Studio Board · Studio Director · prompt'))];
 const visible=desktopTurns(raw,new Set(['mine']));
 assert.deepEqual(visible.map(t=>t.brief),['First','Last']);
 assert.equal(visible[0].result,'Visible');
});
test('look past other turns after switching apps without sending twice',async t=>{
 const {job,connect,rpc,pending,requests}=sharedFixture(t);
 const link=connect(async(method,params)=>{
  if(method!=='thread/turns/list')return rpc(method,params);
  if(!params.cursor)return {data:[],nextCursor:'older'};
  return {data:[{status:'completed',items:[{type:'userMessage',clientId:job().id},{type:'agentMessage',text:'Right turn'}]}]};
 });
 await link.send(job());pending.pop();await link.observe(job());
 assert.equal(job().result,'Right turn');
 assert.equal(requests.filter(m=>m==='thread/queue/add').length,1);
});
test('request changes preserves the original proposal, scope and thread and refuses stale feedback',t=>{
 const {s,id}=fixture(t);
 s.q("UPDATE jobs SET phase='wrap',saved=1,thread='original',status='approval',result='Proposal',received=1 WHERE id=?",id);
 const m={attempt:0,body:'Correct automatic swing'};
 assert.throws(()=>requestChanges(s,s.job(id),{...m,body:' '}));
 requestChanges(s,s.job(id),m);
 const j=s.job(id);
 assert.equal(j.status,'queued');assert.equal(j.thread,'original');assert.equal(j.received,0);
 assert.equal(j.changes,null);assert.equal(j.attempt,1);
 assert.equal(s.one("SELECT body FROM events WHERE kind='proposal' AND job=?",id).body,'Proposal');
 s.q("UPDATE jobs SET status='approval' WHERE id=?",id);
 assert.throws(()=>requestChanges(s,s.job(id),m));
});

test('a resumed Director chat applies the current access level to the thread and turn',async()=>{
 for(const access of ['full','read']){
  const child=new EventEmitter(),requests=[];
  child.stdin=new PassThrough();child.stdout=new PassThrough();child.exitCode=0;
  child.stdin.on('data',line=>{
   const m=JSON.parse(line);requests.push(m);
   const result=({
    initialize:{},'config/read':{config:{mcp_servers:{studio:{command:'node',args:[]}}}},
    'thread/resume':{thread:{id:'A'},sandbox:{type:access==='full'?'workspaceWrite':'readOnly'},approvalPolicy:'never'},
    'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
    'turn/start':{turn:{id:'B'}},'turn/steer':{turnId:'B'}
   })[m.method];
   if(result)queueMicrotask(()=>child.stdout.write(JSON.stringify({id:m.id,result})+'\n'));
  });
  const cwd=tmpdir();
  const runner=session(child,{thread:'A',saved:1,phase:'ask',model:'test',effort:'low',policy:JSON.stringify({access})},cwd,'start',()=>{});
  await runner.steer('Check the workspace');
  const opened=requests.find(r=>r.method==='thread/resume').params;
  assert.equal(opened.sandbox,access==='full'?'workspace-write':'read-only');
  const turn=requests.find(r=>r.method==='turn/start').params;
  assert.equal(turn.approvalPolicy,'never');
  assert.deepEqual(turn.sandboxPolicy,access==='full'?{type:'workspaceWrite',writableRoots:[cwd],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true}:{type:'readOnly',networkAccess:false});
  child.stdout.write(JSON.stringify({method:'turn/completed',params:{threadId:'A',turn:{id:'B',status:'completed'}}})+'\n');
  await later();child.emit('close',0);
 }
});


test('Ask, two delegations, collection and a return to Ask use three threads for three people',async t=>{
 const {s,id}=fixture(t);
 initializeTeam(s);
 const calls=[];
 async function turn(job){
  const j=bindMember(s,job),child=new EventEmitter();
  child.stdin=new PassThrough();child.stdout=new PassThrough();child.exitCode=0;
  const requests=[];
  child.stdin.on('data',line=>{
   const m=JSON.parse(line);
   requests.push(m);
   const thread=m.params?.threadId||j.role;
   const result=({
    initialize:{},'config/read':{config:{mcp_servers:{studio:{command:'node',args:[]}}}},
    'thread/start':{thread:{id:thread},sandbox:{type:'readOnly'},approvalPolicy:'never'},
    'thread/resume':{thread:{id:thread},sandbox:{type:'readOnly'},approvalPolicy:'never'},
    'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
    'turn/start':{turn:{id:j.id}}
   })[m.method];
   if(result)queueMicrotask(()=>child.stdout.write(JSON.stringify({id:m.id,result})+'\n'));
  });
  const runner=session(child,j,tmpdir(),j.brief,e=>{
   if(e.type==='thread.started')openedChat(s,j,e.thread_id);
  });
  await later();
  const threadId=s.job(j.id).thread;
  assert.equal(runner.turnId,j.id);
  assert.equal(threadId,j.role);
  calls.push(...requests.filter(r=>/^thread\//.test(r.method)).map(r=>r.method));
  child.stdout.write(JSON.stringify({method:'turn/completed',params:{threadId,turn:{id:j.id,status:'completed'}}})+'\n');
  await later();child.emit('close',0);
  s.q("UPDATE jobs SET status='completed' WHERE id=?",j.id);
 }
 const create=(role,phase)=>s.job(s.create('lab',role,'T','B',null,phase,null,{cap:1}));
 await turn(s.job(id));
 for(let n=0;n<2;n++){
  const goal=create('Director','route'),pm=create('PM','director');
  await turn(goal);await turn(pm);await turn(create('Audio','worker'));
  s.q("UPDATE jobs SET phase='collect' WHERE id=?",pm.id);
  s.q("UPDATE jobs SET phase='wrap' WHERE id=?",goal.id);
  await turn(s.job(pm.id));await turn(s.job(goal.id));
 }
 await turn(create('Director','ask'));
 assert.equal(calls.filter(x=>x==='thread/start').length,3);
 assert.equal(calls.filter(x=>x==='thread/resume').length,9);
});
test('a resumed Director stays live when a more recent question is complete',t=>{
 const {s,id}=fixture(t);
 const other=s.create('lab','Director','Newer','B',null,'ask');
 s.q("UPDATE jobs SET saved=1,thread='shared',status='completed'");
 s.q("UPDATE jobs SET phase='wrap',status='running' WHERE id=?",id);
 let last;
 const f=fleet(s,null,m=>last=m,()=>()=>{});
 try{
  f.update();assert.equal(last.tasks.length,1);assert.equal(last.tasks[0].job,id);
  s.q("UPDATE jobs SET status='completed' WHERE id=?",id);f.update();
  assert.equal(last.tasks[0].job,other);
 }finally{f.close()}
});

test('Desktop uses the same saved chat and can recover an answer without the queue reader',async t=>{
 const {job,connect,requests,rpc,turns}=sharedFixture(t);
 const parts=sharedInput({...job(),desktop:true,context:'team status'});
 assert.deepEqual(parts.map(p=>p.text),[job().brief]);
 await connect().send(job());
 turns.push({status:'completed',items:[{type:'userMessage',clientId:job().id},{type:'agentMessage',text:'Done'}]});
 await connect(async(m,p)=>{if(m==='thread/queue/list')throw Error('offline');return rpc(m,p)}).observe(job());
 assert.equal(job().result,'Done');
 assert.equal(requests.filter(x=>x==='thread/queue/add').length,1);
});
