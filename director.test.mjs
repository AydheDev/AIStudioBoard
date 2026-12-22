import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {open,validatePlan} from './store.mjs';
import {specialistPolicy,routeSpecialist} from './allocation.mjs';
import {adjustAgent,agentPolicy,choose,requestPolicy,defaults,revision,git,inWindow,validate,settings} from './policy.mjs';
import {workspace,commitChanges,gate,integrate} from './integration.mjs';
import {editInTree} from './files.mjs';
import {requestAccess} from './policy.mjs';
import {accessSetup} from './access.mjs';
import {sessionArgs} from './session.mjs';
import {mayRelay} from './shared.mjs';
import {launcher} from './checks.mjs';
import {findPowerShell,validateVM,vmArguments} from './vm-tests.mjs';
import {cliPath} from './models.mjs';
import {localPath,folderProject} from './monitor.mjs';

function fixture(t,repo=false){
 const base=realpathSync(tmpdir()),dir=mkdtempSync(join(base,'board-04-'));
 const s=open(dir),prefs=settings(s,dir);
 const queue=launcher(s,prefs);
 t.after(()=>{
  queue.close();s.db.close();
  const path=realpathSync(dir);
  if(dirname(path)===base&&basename(path).startsWith('board-04-'))rmSync(path,{recursive:true,force:true});
 });
 if(!repo)return {s,prefs,dir};
 const path=join(dir,'checkout');mkdirSync(path);
 git(path,['init','--quiet']);
 assert.throws(()=>revision(path));
 git(path,['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','--quiet','--allow-empty','-m','test']);
 const pid=s.addProject('Game',path);
 const get=id=>s.one('SELECT * FROM checks WHERE id=?',id);
 async function done(id){
  for(let i=0;i<220&&queue.busy();i++)await delay(35);
  assert.equal(queue.busy(),false);return get(id);
 }
 return {s,prefs,path,pid,get,done,queue};
}
const task=(role,dependsOn=[])=>({role,dependsOn,title:role,brief:'Review input',complexity:'routine'});
const plan=[task('Mechanics'),task('Art'),task('Balance',[1,2])];
test('plans validate roles, cap, repeated and forward edges',()=>{
 assert.deepEqual(validatePlan(plan,3),plan);
 for(const tasks of [[task('A',[1])],[task('A'),task('B',[1,1])],[task(' ')],[task('A',[2]),task('B')]])assert.throws(()=>validatePlan(tasks,3));
 assert.throws(()=>validatePlan(plan,2));
});
test('only the manager submits a plan once, parallel predecessors both unlock a specialist, lead collects',t=>{
 const {s}=fixture(t);
 const lead=s.create('lab','Manager','Plan','Review',null,'director',null,{cap:3});
 const run=id=>s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const finish=(id,answer)=>s.q("UPDATE jobs SET status='completed',result=? WHERE id=?",answer,id);
 run(lead);
 const submit=id=>s.communicate(id,'assign_work',{tasks:plan});
 submit(lead);assert.throws(()=>submit(lead));
 assert.throws(()=>s.expand(lead,'attempt',x=>{if(x.role==='Art')throw Error('rollback');return {}}));
 assert.equal(s.children(lead).length,0);
 const [a,b,c]=s.expand(lead,'specialists ready');
 assert.deepEqual([a,b,c].map(x=>s.job(x).status),['queued','queued','waiting']);
 run(a);assert.throws(()=>submit(a));finish(a,'first');run(c);
 assert.throws(()=>s.communicate(c,'read_handoff'));
 finish(b,'second');
 assert.deepEqual(s.communicate(c,'read_handoff').map(x=>x.content),['first','second']);
 assert.equal(s.job(c).received,1);
 run(lead);assert.throws(()=>s.communicate(lead,'collect_work'));
 finish(c,'third');assert.equal(s.communicate(lead,'collect_work')[2].result,'third');
 assert.equal(s.job(lead).received,1);
});
test('message receipt is idempotent and scoped',t=>{
 const {s}=fixture(t),a=s.create('lab','A','A','A'),b=s.create('lab','B','B','B'),c=s.create(s.addProject('Other'),'C','C','C');
 s.q("UPDATE jobs SET status='running'");
 const note=task_id=>s.communicate(a,'send_note',{task_id,message:'handoff'});
 assert.throws(()=>note(c));note(b);
 for(let i=0;i<2;i++)assert.equal(s.communicate(b,'inbox')[0].message,'handoff');
 assert.equal(s.all('SELECT * FROM receipts').length,1);
});
test('model auto selection, ceiling and invalid settings',()=>{
 const catalog=[{id:'main',default:true,efforts:['low','medium','high'],effort:'medium'},{id:'fast-sol',efforts:['low']}];
 assert.equal(choose(catalog,defaults,'routine').model,'fast-sol');
 assert.equal(choose(catalog,{...defaults,max:'medium'},'complex').effort,'medium');
 assert.throws(()=>choose(catalog,{...defaults,max:'low',effort:'high'}));
 for(const v of [{cap:6},{test:'npm test'},{test:'["npm.cmd","test"]'},{test:'["./node"]'},{days:[7]},{columns:['A','A']}])assert.throws(()=>validate(v));
});
test('project policy inherits defaults and recovery restores missing notes without duplicates',t=>{
 const {s,prefs}=fixture(t);
 prefs.put('all',{cap:4,limit:2});prefs.put('lab',{limit:1});
 assert.equal(prefs.read('lab').cap,4);assert.equal(prefs.read('lab').limit,1);
 prefs.remember('lab','original');
 const file=prefs.files('lab')[0];
 s.q('DELETE FROM memory');prefs.remember('lab','later');
 prefs.restore('lab',file);prefs.restore('lab',file);
 assert.equal(s.all('SELECT * FROM memory').length,2);
 assert.throws(()=>prefs.restore(s.addProject('Other'),file));
});
test('long path prefix still matches the deepest folder',()=>{
 assert.equal(localPath('\\\\?\\C:\\work'),'C:\\work');
 assert.equal(folderProject('\\\\?\\C:\\work\\shader',[{id:'root',path:'C:\\work'},{id:'sub',path:'C:\\work\\shader'}]),'sub');
});
test('overnight window belongs to the day on which it starts',()=>{
 const p={...defaults,days:[1],availability:'scheduled'};
 const yes=(d,h)=>inWindow(p,new Date(2026,11,d,h,0));
 assert.equal(yes(14,21),false);assert.equal(yes(14,22),true);assert.equal(yes(15,5),true);assert.equal(yes(15,6),false);
});
const cmd=code=>JSON.stringify(['node','-e',code]);
test('request gates actual test execution and stores bounded redacted output',async t=>{
 const {prefs,pid,get,done,queue}=fixture(t,true);
 prefs.put(pid,{test:cmd('console.log("token=abcdef")'),availability:'request'});
 const id=queue.enqueue(pid);assert.equal(get(id).status,'approval');assert.throws(()=>queue.enqueue(pid));
 queue.action(id,'run');
 const r=await done(id);assert.equal(r.status,'passed');assert.match(r.details,/hidden/);assert.doesNotMatch(r.details,/abcdef/);
});
test('reserved, modified and changed command cases never execute',t=>{
 const {prefs,pid,get,path,queue}=fixture(t,true);
 const test=cmd('process.exit(0)');
 prefs.put(pid,{test});
 const id=queue.enqueue(pid);assert.equal(get(id).status,'queued');
 prefs.put(pid,{test:cmd('process.exit(1)'),availability:'available'});queue.tick();
 assert.equal(get(id).status,'review');
 prefs.put(pid,{test});
 const next=queue.enqueue(pid);writeFileSync(join(path,'dirty'),'x');
 prefs.put(pid,{test,availability:'available'});queue.tick();
 assert.equal(get(next).status,'review');assert.equal(get(next).attempt,0);assert.throws(()=>queue.enqueue(pid));
});
test('scheduled test runs inside the window and failures stop after one retry',async t=>{
 const {prefs,pid,get,done,queue}=fixture(t,true);
 const test=cmd('process.exit(4)');prefs.put(pid,{test});
 const id=queue.enqueue(pid);prefs.put(pid,{test,availability:'scheduled',retries:1});
 queue.tick(new Date(2026,11,14,15));assert.equal(get(id).attempt,0);
 queue.tick(new Date(2026,11,14,23));assert.equal((await done(id)).status,'queued');
 queue.tick(new Date(2026,11,14,23));assert.equal((await done(id)).status,'failed');assert.equal(get(id).attempt,2);
});
test('cancellation stops the actual test process and startup requires confirmation for interrupted tests',async t=>{
 const {s,prefs,pid,get,done,queue}=fixture(t,true);
 prefs.put(pid,{test:cmd('setTimeout(()=>{},60000)'),availability:'available'});
 const id=queue.enqueue(pid);assert.equal(get(id).status,'running');
 queue.action(id,'cancel');assert.equal((await done(id)).status,'cancelled');
 s.q("UPDATE checks SET status='running' WHERE id=?",id);
 launcher(s,prefs).tick();assert.equal(get(id).status,'approval');
});
test('portable knowledge import checks project name, drops foreign IDs and merges by content',t=>{
 const {s,prefs}=fixture(t);
 const backup={format:1,project:'QA Playground',records:[{pid:'foreign',id:'foreign',body:'Keep this rule',created:Date.now()}]};
 prefs.importNotes('lab',backup);prefs.importNotes('lab',backup);
 const notes=s.all('SELECT * FROM memory');
 assert.equal(notes.length,1);assert.notEqual(notes[0].id,'foreign');assert.equal(notes[0].pid,'lab');
 assert.throws(()=>prefs.importNotes(s.addProject('Game'),backup));
 assert.throws(()=>prefs.importNotes('lab',{...backup,records:[null]}));
});
test('owner can share a selected excerpt without moving the task or widening MCP permissions',t=>{
 const {s,prefs}=fixture(t);
 const id=s.create('lab','Tester','Review','Review'),target=s.addProject('Example');
 assert.throws(()=>prefs.relay(id,target,'public'));
 s.q("UPDATE jobs SET status='completed',result='private' WHERE id=?",id);
 assert.throws(()=>prefs.relay(id,'lab','public'));
 prefs.relay(id,target,'public');
 const record=s.one('SELECT * FROM memory WHERE pid=?',target);
 assert.equal(record.body,'public');assert.equal(s.job(id).pid,'lab');
 assert.doesNotMatch(JSON.stringify(record),/private/);
});

test('per-request budget endpoints and manager choices respect supported models',()=>{
 const catalog=[{id:'main',default:true,efforts:['high','xhigh','medium','low'],effort:'medium'},
  {id:'small-mini',efforts:['medium','low'],effort:'medium'}];
 const pick=(budget,suggestion)=>choose(catalog,{...defaults,max:'persistent',budget},'complex',suggestion);
 assert.equal(pick(1).model,'small-mini');assert.equal(pick(1).effort,'low');
 assert.equal(pick(5,{model:'small-mini',effort:'low'}).effort,'xhigh');
 assert.equal(pick(3,{model:'small-mini',effort:'medium'}).model,'small-mini');
 assert.equal(pick(3,{model:'unavailable',effort:'max'}).model,'main');
 assert.equal(pick(2).effort,'medium');assert.equal(pick(4).effort,'xhigh');
 assert.throws(()=>validate({budget:0}));assert.throws(()=>validate({budget:6}));
 assert.throws(()=>validate({budget:2.5}));
});

test('discover Codex when Start menu has no CLI on PATH',t=>{
 const {dir}=fixture(t);
 const env={LOCALAPPDATA:dir,PATH:''};
 assert.equal(cliPath(env),undefined);
 const add=folder=>{
  const sub=join(dir,folder);mkdirSync(sub,{recursive:true});
  const file=join(sub,'codex.exe');writeFileSync(file,'');return file;
 };
 const bundled=add('runtime/codex/bin');
 assert.equal(cliPath({...env,STUDIO_BOARD_CLI:bundled}),bundled);
 const desktop=add('OpenAI/Codex/bin/f71a721e0e6193a9');
 assert.equal(cliPath(env),desktop);
 const winget=add('Microsoft/WinGet/Packages/OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe');
 assert.equal(cliPath(env),winget);
 const explicit=add('explicit');env.PATH='"'+dirname(explicit)+'"';
 assert.equal(cliPath(env),explicit);
});

test('Ask model and effort are independent from Delegate budget and specialist routing',()=>{
 const catalog=[{id:'main',default:true,efforts:['medium','high','xhigh'],effort:'medium'},{id:'fast-mini',efforts:['low','medium'],effort:'low'}];
 const prefs={...defaults,writes:true,budget:1,model:'fast-mini',max:'medium',askModel:'main',askEffort:'xhigh'};
 const ask=requestPolicy(prefs,'ask',{askAccess:'chat'});
 assert.equal(ask.writes,false);
 assert.equal(choose(catalog,ask).effort,'xhigh');
 assert.equal(choose(catalog,ask).model,'main');
 assert.equal(choose(catalog,requestPolicy(prefs,'ask',{askModel:'fast-mini',askEffort:'low'})).effort,'low');
 const team=requestPolicy(prefs,'goal',{budget:3});
 assert.equal(choose(catalog,team,'routine',{model:'main',effort:'high'}).effort,'high');
 assert.equal(choose(catalog,team,'routine',{model:'fast-mini',effort:'low'}).model,'fast-mini');
 assert.equal(choose(catalog,requestPolicy(prefs,'goal',{budget:5})).effort,'xhigh');
 assert.equal(prefs.budget,1);
 assert.throws(()=>validate({askAccess:'edit'}));
 assert.throws(()=>validate({askEffort:'bogus'}));
 assert.throws(()=>choose(catalog,requestPolicy(prefs,'ask',{askModel:'fast-mini'})));
});

test('chat only suppresses local file tools and cannot be routed to another app',()=>{
 const chat={phase:'ask',saved:1,thread:'x',follow:'a',policy:JSON.stringify({askAccess:'chat'})};
 assert.equal(mayRelay(chat),false);
 assert.equal(mayRelay({...chat,policy:'{}'}),true);
 const args=sessionArgs('abc','engine.cjs','dir',true);
 for(const flag of ['shell_tool','unified_exec','view_image']){
  assert.equal(args[args.indexOf(flag)-1],'--disable');
  assert.ok(!sessionArgs('abc','engine.cjs','dir').includes(flag));
 }
});

test('access is scoped per request and restricted turns cannot fall back',()=>{
 const ask={kind:'ask',type:'new',follow:'prior',delivery:'goal'};
 assert.equal(requestAccess(ask,{}),'edit');
 assert.equal(requestAccess({...ask,delivery:'read'},{askAccess:'chat'}),'chat');
 assert.equal(requestAccess({kind:'goal',delivery:'chat'},{}),'chat');
 assert.throws(()=>requestAccess({...ask,share:true},{}));
 assert.throws(()=>requestAccess({...ask,delivery:'intermediate'},{}));
 assert.throws(()=>requestAccess(ask,{askAccess:'chat'}));
 assert.throws(()=>requestAccess({kind:'goal',delivery:'chat',source:'other'},{}));
});
test('Ask edits an approved new directory in a README-only checkout and requires approval',t=>{
 const {path,s,pid,prefs}=fixture(t,true);
 git(path,['config','user.name','Test']);git(path,['config','user.email','test@example.invalid']);
 git(path,['config','commit.gpgsign','false']);
 writeFileSync(join(path,'README.md'),'Project\n');
 git(path,['add','README.md']);git(path,['commit','-m','Initial project']);
 const cfg={target:git(path,['branch','--show-current']),writes:true,availability:'available',sparse:'game, @root',test:'["node","--version"]',fullTest:false};
 prefs.put(pid,cfg);
 const policy={...cfg,access:'edit',delivery:'goal'};
 const base=revision(path);
 const id=s.create(pid,'Director','Edit','Add file',null,'ask',null,{policy:JSON.stringify(policy),revision:base});
 const tree=workspace(path,s.job(id),cfg);
 s.q("UPDATE jobs SET status='running',changes=? WHERE id=?",JSON.stringify(tree),id);
 const write=name=>editInTree(s,id,'edit_file',{path:name,before:'',after:'hello\n'});
 assert.throws(()=>write('unapproved/main.txt'));
 write('game/main.txt');
 const c={...commitChanges(path,s.job(id),cfg),checkId:'test',stage:'approval'};
 const j={...s.job(id),changes:JSON.stringify(c),status:'approval'};
 const passed={task:id,pid,id:'test',revision:c.commit,status:'passed'};
 assert.equal(gate(j,passed,cfg),'approval');
 assert.throws(()=>integrate(path,j,cfg,passed));
 assert.equal(revision(path),base);
 assert.equal(integrate(path,j,cfg,passed,true).approval,'owner');
 assert.equal(git(path,['show','HEAD:game/main.txt']),'hello');
});

test('guided setup detects branch and saves only after validation without losing overrides',t=>{
 const {s,prefs,path,pid}=fixture(t,true);
 prefs.put(pid,{budget:5,askEffort:'low'});
 const inspect=accessSetup(s,prefs,{pid});
 assert.equal(inspect.branch,git(path,['branch','--show-current']));
 assert.equal(inspect.sparse,'@root');
 const enable={...inspect,pid,folder:path,save:true,check:'git',sparse:'@root, scripts, scenes'};
 assert.throws(()=>accessSetup(s,prefs,{...enable,sparse:'../bad'}));
 assert.throws(()=>accessSetup(s,prefs,{...enable,branch:'stale'}));
 assert.equal(prefs.read(pid).writes,false);
 assert.ok(accessSetup(s,prefs,enable).saved);
 const cfg=prefs.read(pid);
 assert.equal(cfg.target,inspect.branch);assert.equal(cfg.writes,true);
 assert.equal(cfg.budget,5);assert.equal(cfg.askEffort,'low');
 assert.equal(cfg.availability,'available');
 const [gitName,...args]=JSON.parse(cfg.test);
 assert.equal(gitName,'git');assert.equal(git(path,args),'');
});
test('unlinked project setup preserves an existing check and requires review of changed settings',t=>{
 const {s,prefs,path}=fixture(t,true);
 const pid=s.addProject('New project');
 const inspect=accessSetup(s,prefs,{pid,folder:path});
 assert.ok(!s.project(pid).path);
 const enable={...inspect,pid,folder:path,save:true,check:'existing'};
 prefs.put(pid,{test:'["node","--version"]'});
 assert.throws(()=>accessSetup(s,prefs,enable));
 assert.ok(!s.project(pid).path);
 accessSetup(s,prefs,{...enable,existing:prefs.read(pid).test});
 assert.equal(s.project(pid).path,path);
 assert.equal(prefs.read(pid).availability,'request');
 assert.equal(prefs.read(pid).test,'["node","--version"]');
});

import {changeAccess,grantFor,requireGrant,directWriter} from './full-access.mjs';
import {createAgents} from './agent-api.mjs';

test('Full access is bound to a project folder, survives settings changes and cannot revive an old grant',t=>{
 const {s,prefs,pid,path}=fixture(t,true),p=s.project(pid);
 const other=s.addProject('Other');
 assert.throws(()=>requireGrant(s,p));
 assert.throws(()=>changeAccess(s,{pid,folder:join(path,'other'),enabled:true}));
 assert.throws(()=>changeAccess(s,{pid:'lab',folder:path,enabled:true}));
 changeAccess(s,{pid,folder:path,enabled:true});
 const grant=requireGrant(s,p),policy={access:'full',grant:grant.id};
 assert.equal(grantFor(s,s.project(other)),null);
 assert.equal(grantFor(s,{...p,path:'other'}),null);
 prefs.put(pid,{budget:4});
 assert.equal(requireGrant(s,p,policy).id,grant.id);
 assert.equal(requestAccess({type:'new',kind:'ask',delivery:'full'},{}),'full');
 assert.throws(()=>requestAccess({type:'new',kind:'ask',delivery:'full',share:true},{}));
 assert.equal(mayRelay({phase:'ask',saved:1,thread:'A',follow:'B',policy:JSON.stringify(policy)}),false);
 for(const phase of ['ask','worker','custom'])assert.ok(directWriter({phase,policy:JSON.stringify(policy)}));
 for(const phase of ['route','director','wrap','collect'])assert.equal(directWriter({phase,policy:JSON.stringify(policy)}),false);
 const id=s.create(pid,'Director','Question','Assign a task',null,'ask',null,{policy:JSON.stringify(policy)});
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const receipt=createAgents(s,pid,[{key:'implement',role:'Builder',title:'Implement',brief:'Write the code',delivery:'goal'}],[{id:'main',default:true,efforts:['medium'],effort:'medium'}],id);
 const child=s.job(receipt.assignments[0].id);
 assert.ok(directWriter(child));assert.equal(JSON.parse(child.policy).grant,grant.id);
 changeAccess(s,{pid,enabled:false});
 assert.throws(()=>requireGrant(s,p,policy));
 changeAccess(s,{pid,folder:path,enabled:true});
 assert.throws(()=>requireGrant(s,p,policy));
 assert.throws(()=>createAgents(s,pid,[{key:'retry',role:'Worker',title:'Test',brief:'Run tests'}],[],id));
});

import {initializeTeam,currentThread,roster,bindMember,openedChat,occupied,contextFull,retire,handover} from './team.mjs';
test('existing Director wins migration, Ask and Delegate share it, manual reset survives older wrap',t=>{
 const {s}=fixture(t);
 const create=phase=>s.create('lab','Studio Director','T','B',null,phase,null,{cap:2});
 const first=create('ask'),old=create('wrap');
 s.q("UPDATE jobs SET saved=1,thread=id,status='completed'");
 initializeTeam(s);
 const id=create('route'),goal=bindMember(s,s.job(id));
 assert.equal(goal.thread,first);
 assert.equal(goal.follow,first);
 s.q("UPDATE jobs SET phase='wrap',status='waiting' WHERE id=?",id);
 const question=s.job(create('ask'));
 assert.equal(occupied(s,question),false);
 assert.equal(bindMember(s,question).thread,first);
 s.q("UPDATE jobs SET status='running' WHERE id=?",question.id);
 assert.equal(occupied(s,goal),true);
 const fresh=create('ask');
 s.q('UPDATE jobs SET freshChat=1 WHERE id=?',fresh);
 assert.equal(bindMember(s,s.job(fresh)).thread,null);
 openedChat(s,s.job(fresh),'replacement');
 openedChat(s,s.job(old),old);
 initializeTeam(s);
 assert.equal(currentThread(s,'lab'),'replacement');
 assert.equal(bindMember(s,s.job(create('route'))).thread,'replacement');
 assert.equal(s.job(first).thread,first);
});
test('successive plans reuse real manager and worker threads without reusing permissions, model or task IDs',t=>{
 const {s}=fixture(t);initializeTeam(s);
 const start=()=>s.create('lab','Project manager','Plan','Review',null,'director',null,{cap:3});
 const first=start();
 openedChat(s,s.job(first),'manager-chat');
 const planFor=(id,tasks)=>{s.q("UPDATE jobs SET status='running' WHERE id=?",id);return s.communicate(id,'assign_work',{tasks})};
 planFor(first,[task('Art & QA')]);
 const [art]=s.expand(first,'go',()=>({model:'large',policy:'{"access":"full"}'}));
 openedChat(s,s.job(art),'art-chat');
 s.q("UPDATE jobs SET status='completed'");
 const next=start();
 assert.equal(bindMember(s,s.job(next)).thread,'manager-chat');
 assert.throws(()=>planFor(next,[task('Audio')]),/newRoleReason/);
 planFor(next,[task('art and QA'),{...task('Audio',[1]),newRoleReason:'Need sound engineering'}]);
 const [again,sound]=s.expand(next,'go',()=>({model:'small',policy:'{"access":"read"}'}));
 const j=bindMember(s,s.job(again));
 assert.equal(j.thread,'art-chat');assert.equal(j.follow,art);assert.equal(j.lead,next);
 assert.equal(j.model,'small');assert.equal(JSON.parse(j.policy).access,'read');
 assert.deepEqual(s.parents(sound).map(x=>x.id),[again]);
 assert.deepEqual(roster(s,'lab').sort(),['Art & QA','Audio']);
 assert.equal(bindMember(s,s.job(sound)).thread,null);
 const other=s.create(s.addProject('Other'),'Art & QA','T','B',null,'worker');
 assert.equal(bindMember(s,s.job(other)).thread,null);
 s.q("UPDATE jobs SET status='running' WHERE id=?",sound);
 assert.ok(occupied(s,s.job(s.create('lab','Audio','T','B',null,'worker'))));
});
test('only terminal context exhaustion rotates with bounded history, never replaying tools',t=>{
 const {s}=fixture(t);initializeTeam(s);
 const ask=()=>s.job(s.create('lab','Studio Director','Q','B',null,'ask'));
 const a=ask();openedChat(s,a,'original');
 s.q("UPDATE jobs SET status='completed',result=?,usage=9999999 WHERE id=?",'remember this'+'x'.repeat(5000),a.id);
 const b=bindMember(s,ask());
 assert.equal(b.thread,'original');
 assert.ok(contextFull('contextWindowExceeded'));
 assert.ok(contextFull('Your input exceeds the context window of this model.'));
 for(const problem of ['thread is locked','timeout','token quota exceeded','model unavailable'])assert.equal(contextFull(problem),false);
 assert.ok(retire(s,b,false));
 const replacement=bindMember(s,s.job(b.id));
 assert.equal(replacement.thread,null);
 assert.match(handover(s,replacement),/remember this/);assert.ok(handover(s,replacement).length<1400);
 openedChat(s,replacement,'second');
 const c=bindMember(s,ask());
 assert.equal(c.thread,'second');assert.equal(retire(s,c,true),false);
 assert.equal(s.job(c.id).thread,'second');
 assert.equal(bindMember(s,ask()).handover,'second');
 assert.equal(s.job(a.id).thread,'original');
});

import {direction,autonomyLevel,autonomyLevels} from './autonomy.mjs';
test('autonomy is a project preference shared by Ask and Delegate, independent of authorization',t=>{
 const {s,prefs,dir}=fixture(t);
 const other=s.addProject('Other');
 assert.equal(autonomyLevels.length,5);
 for(const [i,[key]] of autonomyLevels.entries()){
  prefs.put('lab',{autonomy:key,limit:4});
  const p=settings(s,dir).read('lab');
  assert.equal(autonomyLevel(p.autonomy),i+1);
  for(const kind of ['ask','goal']){
   const policy=requestPolicy(p,kind,{budget:5,autonomy:'semi'});
   assert.equal(policy.autonomy,key);
   assert.equal(policy.writes,false);
   assert.equal(requestAccess({kind,delivery:'read'},policy),'read');
  }
  assert.equal(prefs.read(other).autonomy,'semi');
 }
 assert.match(direction('auto'),/genuinely blocked/);
 assert.throws(()=>prefs.put('lab',{autonomy:'unsafe'}));
});

test('two assignments for one role queue behind the same writer before a thread ID exists',t=>{
 const {s}=fixture(t);initializeTeam(s);
 const id=s.create('lab','Manager','Plan','B',null,'director',null,{cap:2});
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 s.communicate(id,'assign_work',{tasks:[task('Audio'),task('audio')]});
 const [a,b]=s.expand(id,'ok');
 s.q("UPDATE jobs SET status='running' WHERE id=?",a);
 assert.ok(occupied(s,s.job(b)));
 openedChat(s,s.job(a),'audio-session');
 s.q("UPDATE jobs SET status='completed' WHERE id=?",a);
 assert.equal(occupied(s,s.job(b)),false);
 assert.equal(bindMember(s,s.job(b)).thread,'audio-session');
 const api=s.create('lab','AUDIO','Follow-up','C');
 s.q('UPDATE jobs SET apiMember=1 WHERE id=?',api);
 assert.equal(bindMember(s,s.job(api)).thread,'audio-session');
});

import {selectDirector,rememberAccess,chatPermission} from './team.mjs';
test('Director chat permissions follow the selection across reopen and context rollover',t=>{
 const {s}=fixture(t);initializeTeam(s);
 const ask=()=>s.job(s.create('lab','Director','Q','B',null,'ask'));
 rememberAccess(s,'lab','guarded');
 const first=ask();openedChat(s,first,'main');
 assert.equal(chatPermission(s,'lab'),'guarded');
 const other=ask();openedChat(s,other,'old');
 selectDirector(s,other.id,'lab');
 rememberAccess(s,'lab','chat');
 assert.throws(()=>selectDirector(s,first.id,'wrong'));
 selectDirector(s,first.id,'lab');initializeTeam(s);
 assert.equal(chatPermission(s,'lab'),'guarded');
 const b=bindMember(s,ask());retire(s,b,false);
 openedChat(s,bindMember(s,s.job(b.id)),'next');
 assert.equal(chatPermission(s,'lab'),'guarded');
 assert.equal(chatPermission(s,'lab','old'),'chat');
 assert.throws(()=>selectDirector(s,first.id,'lab'));
 assert.equal(requestAccess({kind:'ask',type:'new',delivery:'guarded'},{}),'guarded');
 assert.throws(()=>requestAccess({kind:'goal',type:'new',delivery:'guarded',share:true},{}));
 assert.equal(mayRelay({...b,policy:'{"access":"guarded"}'}),false);
});

test('Git surfaces the offending line, keeps the staged work and accepts the corrected candidate',t=>{
 const {path,s,pid,prefs}=fixture(t,true);
 git(path,['config','user.name','Test']);git(path,['config','user.email','test@example.invalid']);
 git(path,['config','commit.gpgsign','false']);git(path,['config','core.whitespace','trailing-space']);
 const cfg={target:git(path,['branch','--show-current']),writes:true,availability:'available',sparse:'@root',test:'["node","--version"]',fullTest:false};
 prefs.put(pid,cfg);
 const policy={...cfg,access:'guarded',delivery:'goal'},base=revision(path);
 const id=s.create(pid,'Director','Edit','Add file',null,'ask',null,{policy:JSON.stringify(policy),revision:base});
 const tree=workspace(path,s.job(id),cfg);
 s.q("UPDATE jobs SET status='running',changes=? WHERE id=?",JSON.stringify(tree),id);
 const file=join(tree.path,'motion.gd');
 writeFileSync(file,'var speed = 4   \n');
 assert.throws(()=>commitChanges(path,s.job(id),cfg),/Git check failed.*motion\.gd:1:/);
 assert.equal(revision(path),base);
 writeFileSync(file,'var speed = 4\n');
 const c={...commitChanges(path,s.job(id),cfg),rechecked:true,checkId:'check',stage:'approval'};
 const j={...s.job(id),changes:JSON.stringify(c),status:'approval'};
 const passed={task:id,pid,id:'check',revision:c.commit,status:'passed'};
 assert.equal(gate(j,passed,cfg),'approval');
 assert.equal(integrate(path,j,cfg,passed,true).approval,'owner');
});

test('agent overrides survive plan expansion, isolate siblings and reject stale or unsupported changes',t=>{
 const {s}=fixture(t);
 const catalog=[{id:'main',efforts:['low','medium','high'],effort:'medium',default:true},{id:'lite',efforts:['low','medium'],effort:'low'}];
 const policy={...defaults,coordination:true,model:'main',effort:'high',access:'read'};
 const id=s.create('lab','Manager','Plan','Review',null,'director',null,{cap:3,policy:JSON.stringify(policy)});
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 s.communicate(id,'assign_work',{tasks:plan});
 s.q("UPDATE jobs SET status='approval' WHERE id=?",id);
 const cfg=id=>JSON.parse(s.job(id).policy);
 const set=(id,values,other={})=>{
  const j=s.job(id);
  adjustAgent(s,catalog,j,{phase:j.phase,status:j.status,attempt:j.attempt,values,...other},cfg(id));
 };
 const first={index:0,role:'Mechanics'},manual={model:'lite',effort:'medium',access:'full'};
 assert.throws(()=>set(id,manual,{...first,attempt:3}),/changed/);
 assert.throws(()=>set(id,manual,{...first,role:'Art'}),/specialist/);
 assert.throws(()=>set(id,{...manual,effort:'high'},first),/effort/);
 set(id,manual,first);
 set(id,{model:'',effort:''},first);
 assert.equal(cfg(id).specialistOverrides.length,0);
 set(id,manual,first);
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const [a,b]=s.expand(id,'Ready',(task,tasks)=>{
  const p=specialistPolicy(cfg(id),task,tasks);
  return {...routeSpecialist(catalog,p,task.role),policy:JSON.stringify(p)};
 });
 assert.deepEqual([s.job(a).model,s.job(a).effort,cfg(a).access],['lite','medium','read']);
 assert.equal(cfg(b).model,'');assert.equal(cfg(b).effort,'');assert.ok(!cfg(a).specialistOverrides);
 assert.throws(()=>set(a,{...manual,model:'missing'}),/available/);
 set(a,{model:'main',effort:'high',budget:2});
 assert.deepEqual([s.job(a).model,s.job(a).normalEffort,cfg(a).access],['main','high','read']);
 s.q("UPDATE jobs SET status='running' WHERE id=?",a);
 set(a,manual);
 assert.deepEqual([s.job(a).model,s.job(a).effort],['main','high']);
 assert.equal(cfg(a).nextChoice.model,'lite');
 s.q("UPDATE jobs SET status='queued' WHERE id=?",a);
 set(a,cfg(a).nextChoice);
 assert.equal(cfg(a).nextChoice,undefined);
 assert.deepEqual([s.job(a).model,s.job(a).effort,cfg(a).access],['lite','medium','read']);
 const ask=agentPolicy(policy,{phase:'ask'},manual);
 assert.deepEqual([ask.askModel,ask.askEffort,ask.access],['lite','medium','read']);
});

test('PowerShell 7.7 discovery works without PATH and VM arguments stay literal',t=>{
 const {dir}=fixture(t);
 const home=join(dir,'PowerShell','7.7');mkdirSync(home,{recursive:true});
 const exe=join(home,'pwsh.exe');writeFileSync(exe,'');
 assert.equal(findPowerShell({ProgramFiles:dir}),realpathSync(exe));
 assert.equal(findPowerShell({PATH:home}),realpathSync(exe));
 assert.throws(()=>findPowerShell({PATH:'.'}),/PowerShell 7/);
 assert.deepEqual(vmArguments('["one guest","a;b"]'),[['one guest','a;b']]);
 for(const raw of ['bad','[1]','{"command":"x"}','["oops\\n"]','[["nested"]]'])assert.throws(()=>vmArguments(raw));
 const cfg={vmScript:'C:\\QA\\test.ps1',vmCheck:'[]',vmRun:'["run"]'};
 assert.throws(()=>validateVM({...cfg,vmScript:'relative.ps1'}));
 assert.throws(()=>validateVM({...cfg,vmSimulate:cfg.vmRun}),/distinct/);
 assert.throws(()=>validateVM({...cfg,vmAuto:true}),/regular/);
});
function vmFixture(t){
 const f=fixture(t,true);
 const vmScript=join(dirname(f.path),'Example runner.ps1');
 writeFileSync(vmScript,[
  'param([string]$Mode,[string]$Guest)',
  'if (!$env:STUDIO_TEST_ID -or $env:STUDIO_TEST_REVISION -ne (git rev-parse HEAD) -or $env:STUDIO_TEST_ROOT -ne (Get-Location).Path) { exit 12 }',
  'Write-Output "fake $Mode $Guest"',
  'if ($Guest -eq "unavailable") { Write-Output "Access denied"; exit 4 }',
  'if ($Mode -eq "blocked") { Write-Output "Launch blocked"; exit 5 }',
  'exit 0'
 ].join('\r\n'));
 const cfg={vmScript,vmCheck:'[["check","guest A"],["check","guest B"]]',vmSimulate:'["simulate"]',vmRun:'["dispatch"]',
  availability:'available',test:cmd('console.log("regular tests")')};
 f.prefs.put(f.pid,cfg);
 return {...f,cfg};
}
test('VM checks use two fake guests and separate simulation from automatic dispatch',{skip:process.platform!=='win32'},async t=>{
 const {pid,prefs,cfg,queue,done,get}=vmFixture(t);
 const simulate=await done(queue.enqueue(pid,null,null,'simulate'));
 assert.equal(simulate.status,'passed',simulate.details);
 assert.match(simulate.details,/fake check guest A[\s\S]*fake check guest B[\s\S]*fake simulate/);
 assert.doesNotMatch(simulate.details,/fake dispatch|regular tests/);
 const normal=await done(queue.enqueue(pid));
 assert.equal(normal.status,'passed');assert.doesNotMatch(normal.details,/fake/);
 prefs.put(pid,{...cfg,vmAuto:true});
 const live=await done(queue.enqueue(pid));
 assert.equal(live.status,'passed',live.details);
 assert.match(live.details,/regular tests[\s\S]*fake check guest B[\s\S]*fake dispatch/);
 prefs.put(pid,{...cfg,vmAuto:true,test:cmd('process.exit(2)')});
 const failed=await done(queue.enqueue(pid));
 assert.equal(failed.status,'failed');assert.doesNotMatch(failed.details,/fake/);
 prefs.put(pid,{...cfg,availability:'request'});
 const id=queue.enqueue(pid,null,null,'workers');
 assert.equal(get(id).status,'approval');
 queue.action(id,'run');
 const workers=await done(id);assert.equal(workers.status,'passed',workers.details);
 assert.doesNotMatch(workers.details,/fake dispatch|fake simulate/);
});
test('VM dispatch stops on blocked workers, changed scripts or interrupted runs without retrying',{skip:process.platform!=='win32'},async t=>{
 const {pid,prefs,cfg,queue,done,get,s}=vmFixture(t);
 prefs.put(pid,{...cfg,vmCheck:'[["check","guest A"],["check","unavailable"]]'});
 const offline=await done(queue.enqueue(pid,null,null,'dispatch'));
 assert.equal(offline.status,'failed');assert.match(offline.details,/Access denied/);assert.doesNotMatch(offline.details,/fake dispatch/);
 prefs.put(pid,{...cfg,vmRun:'["blocked"]'});
 const blocked=await done(queue.enqueue(pid,null,null,'dispatch'));
 assert.equal(blocked.status,'failed');assert.match(blocked.details,/Launch blocked/);assert.equal(blocked.attempt,1);
 s.q("UPDATE checks SET status='running' WHERE id=?",blocked.id);
 launcher(s,prefs).tick();assert.equal(get(blocked.id).status,'review');
 prefs.put(pid,{...cfg,availability:'reserved'});
 const id=queue.enqueue(pid,null,null,'dispatch');
 assert.equal(get(id).status,'queued');
 writeFileSync(cfg.vmScript,'exit 0');
 prefs.put(pid,cfg);queue.tick();
 assert.equal(get(id).status,'review');assert.equal(get(id).attempt,0);
});
