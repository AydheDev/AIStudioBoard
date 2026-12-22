import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,unlinkSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {open} from './store.mjs';
import {explainWaits} from './network.mjs';
import {validateFiles,saveFiles,jobFiles} from './attachments.mjs';
import {requestKey,checkDuplicate,waitForWriter,retryNow,pendingWriter} from './delivery.mjs';

function fixture(t,phase='ask'){
 const dir=mkdtempSync(join(tmpdir(),'delivery-'));
 const f={s:open(dir)};
 t.after(()=>{
  f.s.db.close();
  for(const file of readdirSync(dir))if(file.startsWith('studio.db'))unlinkSync(join(dir,file));
  rmdirSync(join(dir,'playground'));rmdirSync(dir);
 });
 const {s}=f;
 f.id=s.create('lab','Studio Director','Title','Do this',null,phase,null,{cap:3,policy:JSON.stringify({access:'full',grant:'original',budget:4}),model:'chosen',effort:'high'});
 s.q("UPDATE jobs SET thread='original',saved=1,status='running' WHERE id=?",f.id);
 f.job=()=>f.s.job(f.id);
 f.restart=()=>{f.s.db.close();f.s=open(dir)};
 return f;
}
test('writer waits survive restart with the same grant, worktree, thread and attachment',t=>{
 const f=fixture(t),id=f.id;
 f.s.q("UPDATE jobs SET changes=? WHERE id=?",JSON.stringify({path:'existing'}),id);
 saveFiles(f.s,id,validateFiles([{kind:'paste',name:'notes.md',body:'a'.repeat(5500)}]));
 const before=f.job();
 waitForWriter(f.s,before,100);
 f.restart();
 const j=f.job();
 for(const k of ['id','thread','changes','model','effort','policy','brief'])assert.equal(j[k],before[k]);
 assert.equal(jobFiles(f.s,j)[0].body.length,5500);
 assert.equal(j.status,'waiting');assert.equal(j.retryAt,3100);
 assert.equal(explainWaits([j],[])[0].wait.who,'chat access');
 assert.equal(pendingWriter(j,3099),true);assert.equal(pendingWriter(j,3100),false);
 retryNow(f.s,id);assert.equal(pendingWriter(f.job()),false);
 f.s.q("UPDATE jobs SET status='cancelled' WHERE id=?",id);
 assert.throws(()=>retryNow(f.s,id));assert.throws(()=>waitForWriter(f.s,before));
});
test('retry delay caps at one minute and does not flood history or create assignments',t=>{
 const {s,id,job}=fixture(t);
 for(let n=0;n<10;n++){
  s.q("UPDATE jobs SET status='running' WHERE id=?",id);
  waitForWriter(s,job(),0);
  assert.equal(job().retryAt,Math.min(60000,3000*2**n));
 }
 assert.equal(s.all("SELECT * FROM events WHERE kind='writer'").length,1);
 assert.equal(s.all('SELECT * FROM jobs').length,1);
});
test('prevent repeated clicks on a pending request, distinguish file contents, allow deliberate repetition later',t=>{
 const {s,id}=fixture(t);
 const key=body=>requestKey({brief:'Do this',files:[{name:'notes.md',body,kind:'text'}]},'route','full');
 s.q("UPDATE jobs SET requestKey=? WHERE id=?",key('A'),id);
 for(const status of ['waiting','running','queued','paused','approval']){
  s.q("UPDATE jobs SET status=? WHERE id=?",status,id);
  assert.throws(()=>checkDuplicate(s,'lab','original',key('A')),/already/);
 }
 checkDuplicate(s,'lab','other',key('A'));checkDuplicate(s,'lab','original',key('B'));
 s.q("UPDATE jobs SET status='completed' WHERE id=?",id);
 checkDuplicate(s,'lab','original',key('A'));
});

import {dispatch,deliverReport,directorContext} from './execution.mjs';
import {initializeTeam,openedChat,bindMember,currentThread} from './team.mjs';
test('switch apps while manager works, restart, return a single report and reuse the manager',async t=>{
 const f=fixture(t,'route'),{s,id}=f; initializeTeam(s);
 openedChat(s,f.job(),'original');
 const manager=dispatch(s,f.job(),'Do this');
 assert.throws(()=>dispatch(s,f.job(),'Do this'));
 assert.equal(s.children(id).length,1);
 const m=s.job(manager);
 assert.equal(m.policy,f.job().policy);
 assert.equal(m.effort,'high');
 assert.equal(deliverReport(s,f.job(),()=>assert.fail()),false);
 const external=await directorContext(s,m,async(method,p)=>{
  assert.equal(method,'thread/turns/list');assert.equal(p.threadId,'original');
  const turn=(id,startedAt,text)=>({id,startedAt,status:'completed',items:[{type:'userMessage',content:[{type:'text',text}]},{type:'commandExecution',text:'secret'}]});
  return {data:[turn('b',Date.now()/1000+20,'future'),turn('a',1,'move left')]};
 });
 assert.match(external,/move left/);assert.doesNotMatch(external,/future|secret/);
 openedChat(s,m,'manager');
 const ask=s.create('lab','Studio Director','Title','Another question',null,'ask');
 assert.equal(bindMember(s,s.job(ask)).thread,'original');
 s.q("UPDATE jobs SET phase='collect',status='completed',received=1,result='Report' WHERE id=?",manager);
 f.restart();
 const settle=(id,status,problem,result)=>f.s.q('UPDATE jobs SET status=?,result=? WHERE id=?',status,result,id);
 assert.ok(deliverReport(f.s,f.job(),settle));
 assert.equal(deliverReport(f.s,f.job(),settle),false);
 assert.equal(f.job().status,'approval');assert.equal(f.job().result,'Report');
 assert.equal(currentThread(f.s,'lab'),'original');
 f.s.q("UPDATE jobs SET status='running' WHERE id=?",ask);
 assert.equal(f.s.communicate(ask,'project_context',{id}).body,'Report');
 f.s.q("UPDATE jobs SET status='completed' WHERE id=?",ask);
 const id2=f.s.create('lab','Studio Director','Title','Next',null,'route',null,{cap:2});
 const mgr2=dispatch(f.s,bindMember(f.s,f.s.job(id2)),'Next');
 assert.equal(bindMember(f.s,f.s.job(mgr2)).thread,'manager');
});
test('never accept a missing manager report or let a blocked manager start a second plan',t=>{
 const {s,id,job}=fixture(t,'route');
 const manager=dispatch(s,job(),'Do this');
 s.q("UPDATE jobs SET status='review' WHERE id=?",manager);
 assert.ok(deliverReport(s,job(),(owner,status)=>{assert.equal(owner,id);assert.equal(status,'review')}));
 assert.equal(s.children(id).length,1);
});

import {holdQuestion,answerQuestion} from './delivery.mjs';
import {guidance} from './conversations.mjs';
test('Director forwards one owner answer back to the same worker while the team waits',t=>{
 const f=fixture(t,'worker'),{s,id}=f;
 const before=f.job();
 const question='Which engine version?';
 s.communicate(id,'ask_owner',{question});
 assert.throws(()=>s.communicate(id,'ask_owner',{question}));
 assert.ok(holdQuestion(s,id,'I need a version.'));
 f.restart();
 const j=f.job(),answer={id,pid:j.pid,thread:j.thread,questionSeq:j.questionSeq,body:'Use 4.3',files:validateFiles([{name:'answer.md',kind:'text',body:'Version 4.3'}])};
 assert.equal(j.status,'paused');assert.equal(explainWaits([j],[])[0].wait.detail,question);
 for(const bad of [{pid:'other'},{thread:'different'},{questionSeq:0}])assert.throws(()=>answerQuestion(f.s,{...answer,...bad}));
 answerQuestion(f.s,answer);
 assert.throws(()=>answerQuestion(f.s,answer));
 assert.equal(f.job().question,null);assert.equal(f.job().status,'queued');
 assert.equal(f.job().thread,before.thread);assert.equal(f.job().policy,before.policy);
 assert.match(guidance(f.s,id),/Use 4.3/);assert.equal(jobFiles(f.s,f.job()).length,1);
 assert.equal(f.s.all('SELECT * FROM jobs').length,1);
});
test('owner replies cannot approve, resume or change a stale Git candidate',t=>{
 const {s,id,job}=fixture(t,'worker');
 for(const status of ['approval','review','cancelled']){
  s.q("UPDATE jobs SET status=?,changes='{}',question='Old question' WHERE id=?",status,id);
  assert.throws(()=>answerQuestion(s,{id,pid:'lab',thread:'original',questionSeq:0,body:'Yes'}));
  assert.equal(job().status,status);assert.equal(job().changes,'{}');
 }
});

import {holdUnsentGoals,savedGoal,replaceSavedGoal} from './execution.mjs';
import {goalCommand,goalDraft} from './goals.mjs';
import {queueGuidance} from './conversations.mjs';
import {canHandoff} from './shared.mjs';

function lockedContact(t){
 const f=fixture(t,'custom'),{s,id}=f;
 initializeTeam(s);
 const previous=s.create('lab','Studio Director','Previous','Old',null,'route',null,{cap:3});
 openedChat(s,s.job(previous),'original');
 s.q("UPDATE jobs SET status='review' WHERE id=?",previous);
 s.q("UPDATE jobs SET brief='/goal Delegate to the existing team',status='waiting',lockCount=7,retryAt=1,follow=?,contactFor=?,policy=? WHERE id=?",previous,previous,JSON.stringify({access:'read'}),id);
 queueGuidance(s,id,'lab','Check implementation access');
 return f;
}
test('recover a seven-retry Director contact after upgrade without executing the read-only reply',t=>{
 const f=lockedContact(t),{id}=f;
 saveFiles(f.s,id,validateFiles([{name:'notes.md',kind:'text',body:'notes'}]));
 f.restart();const s=f.s;
 holdUnsentGoals(s);holdUnsentGoals(s);
 assert.equal(f.job().status,'review');assert.equal(f.job().retryAt,null);
 assert.equal(s.children(id).length,0);assert.equal(f.job().bridge,'goalReview');
 const draft=savedGoal(s,id,'lab','original');
 assert.equal(draft.brief,'Delegate to the existing team\n\nAdditional guidance\nCheck implementation access');
 assert.equal(draft.files[0].body,'notes');
 const m={kind:'goal',pid:'lab',recovery:{id,thread:'original'}};
 assert.throws(()=>savedGoal(s,id,'outside','original'));
 assert.throws(()=>s.tx(()=>{replaceSavedGoal(s,m);throw Error('validation failed')}));
 assert.equal(f.job().archived,0);
 const next=s.tx(()=>{
  replaceSavedGoal(s,m);
  return s.create('lab','Studio Director','Milestone',draft.brief,null,'route',null,{cap:3,policy:JSON.stringify({access:'edit',delivery:'milestone'})});
 });
 assert.throws(()=>s.tx(()=>replaceSavedGoal(s,m)));
 const manager=dispatch(s,bindMember(s,s.job(next)),draft.brief);
 assert.equal(s.job(next).thread,'original');
 assert.equal(s.job(manager).brief,draft.brief);
 assert.equal(JSON.parse(s.job(manager).policy).delivery,'milestone');
 assert.equal(s.children(next).length,1);assert.equal(f.job().archived,1);
});
test('never reroute a shared, started, cancelled or uncertain goal',t=>{
 const {s,id,job}=lockedContact(t);
 for(const bridge of ['queued','sending','responding']){
  s.q('UPDATE jobs SET bridge=? WHERE id=?',bridge,id);
  holdUnsentGoals(s);assert.equal(job().bridge,bridge);
 }
 s.q("UPDATE jobs SET bridge=NULL,status='cancelled' WHERE id=?",id);
 holdUnsentGoals(s);assert.equal(job().status,'cancelled');
 s.q("UPDATE jobs SET status='waiting' WHERE id=?",id);
 s.event(id,'turn','Already started');
 holdUnsentGoals(s);assert.equal(job().bridge,null);
});
test('pending guidance follows a saved goal to the manager exactly once',t=>{
 const {s,id,job}=fixture(t,'route');
 s.q("UPDATE jobs SET status='waiting' WHERE id=?",id);
 queueGuidance(s,id,'lab','First step');assert.throws(()=>queueGuidance(s,id,'lab','First step'));
 const manager=dispatch(s,job(),'Brief');
 assert.equal(guidance(s,id),'');assert.equal(guidance(s,manager),'First step');
 assert.throws(()=>dispatch(s,job(),'Brief'));
});
test('slash command is explicit, case insensitive and preserves long guidance',()=>{
 assert.equal(goalCommand('  /GOAL\nOne'),'One');
 for(const value of ['Discuss /goal','/goals','/goalkeeper','hello'])assert.equal(goalCommand(value),null);
 const draft=goalDraft({brief:'/goal '+ 'X'.repeat(4950)},'Y'.repeat(750),[]);
 assert.equal(draft.files[0].kind,'paste');assert.ok(draft.files[0].body.endsWith('Y'.repeat(750)));
});
test('manual Desktop handoff is limited to an unsent locked read-only request',t=>{
 const {job}=lockedContact(t);
 assert.ok(canHandoff(job()));
 for(const patch of [{bridge:'queued'},{changes:'{}'},{status:'running'},{retryAt:null},{policy:'{"access":"full"}'},{policy:'{"access":"chat"}'}])
  assert.equal(canHandoff({...job(),...patch}),false);
});
