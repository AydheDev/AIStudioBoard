import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,unlinkSync,rmdirSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {open} from './store.mjs';
import {defaults,pinEffort} from './policy.mjs';
import {parseScope,allowed,writable,gate} from './integration.mjs';
import {editInTree} from './files.mjs';

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'board-merge-')),s=open(dir);
 t.after(()=>{s.db.close();for(const n of readdirSync(dir))if(n.startsWith('studio.db'))unlinkSync(join(dir,n));rmdirSync(join(dir,'playground'));rmdirSync(dir)});
 return s;
}
const cfg={...defaults,writes:true,target:'main',sparse:'src',test:'["node","spec.js"]'};
function candidate(kind='intermediate',sensitive=false){
 return {id:'test',pid:'p',phase:'worker',policy:JSON.stringify({...cfg,delivery:kind}),changes:JSON.stringify({checkId:'check',kind,commit:'head',sensitive})};
}
const pass={task:'test',pid:'p',id:'check',revision:'head',status:'passed'};
test('scope permits only named folders or root files',()=>{
 const scope=parseScope('src, @root, Assets/Scripts');
 assert(allowed('src/nested/Main.cs',scope));assert(allowed('main.js',scope));
 for(const f of ['.git/config','src/.env','src/../main.js','vendor/test.c','secrets.env','src/a.pem','srcx/file','Assets/Other/x'])assert.equal(allowed(f,scope),false,f);
 for(const x of ['.','../src','/root','.git','x:*','//network',''])assert.throws(()=>parseScope(x));
});
test('only ordinary intermediate changes can auto-merge',()=>{
 assert.equal(gate(candidate(),pass,cfg),'automatic');
 for(const kind of ['goal','milestone'])assert.equal(gate(candidate(kind),pass,cfg),'approval');
 assert.equal(gate(candidate('intermediate',true),pass,cfg),'approval');
 assert.equal(gate(candidate(),pass,{...cfg,autonomy:'supervised'}),'approval');
 assert.equal(writable(candidate()),true);assert.equal(writable({...candidate(),phase:'ask'}),false);
});
test('mismatched test identity, failing checks or revoked permission block all merge paths',()=>{
 for(const delta of [{task:'other'},{id:'other'},{revision:'old'},{status:'failed'},{pid:'other'}])assert.throws(()=>gate(candidate(),{...pass,...delta},cfg));
 for(const delta of [{writes:false},{test:'other'},{target:'elsewhere'},{sparse:'more'},{fullTest:true}])assert.throws(()=>gate(candidate(),pass,{...cfg,...delta}));
});
test('manager cannot downgrade a goal or milestone by labelling every change intermediate',t=>{
 const s=fixture(t);
 for(const delivery of ['goal','milestone']){
  const id=s.create('lab','Planner','Title','Plan',null,'director',null,{cap:3,policy:JSON.stringify({...cfg,delivery})});
  s.q("UPDATE jobs SET status='running' WHERE id=?",id);
  const task={role:'Developer',title:'Task',brief:'Implement',dependsOn:[]};
  assert.throws(()=>s.communicate(id,'assign_work',{tasks:[task]}));
  s.communicate(id,'assign_work',{tasks:[{...task,delivery:'intermediate'},{...task,delivery:'intermediate'},{...task,delivery:'read'}]});
  assert.deepEqual(JSON.parse(s.job(id).plan).map(x=>x.delivery),['intermediate',delivery,'read']);
 }
});
test('file tools reject chat-only tasks or stopped agents',t=>{
 const s=fixture(t),id=s.create('lab','Helper','Title','Explain');
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 assert.throws(()=>editInTree(s,id,'edit_file',{path:'app.js',before:'',after:'example'}),/No active/);
 s.q("UPDATE jobs SET status='cancelled' WHERE id=?",id);
 assert.throws(()=>editInTree(s,id,'read_file',{path:'app.js'}),/No active/);
});
test('chat reasoning pin survives a follow-up without changing other chats or the historical effort',t=>{
 const s=fixture(t),catalog=[{id:'model',efforts:['low','medium','high','xhigh'],default:true,effort:'medium'}];
 const create=(thread,status)=>{
  const id=s.create('lab','Director','Title','Ask',null,'ask',null,{model:'model',effort:'medium',policy:JSON.stringify(defaults)});
  s.q('UPDATE jobs SET thread=?,status=?,saved=1 WHERE id=?',thread,status,id);return id;
 };
 const a=create('one','completed'),b=create('one','queued'),c=create('two','queued');
 pinEffort(s,catalog,s.job(a),'low');
 assert.equal(s.job(a).effort,'medium');assert.equal(s.job(a).pin,'low');assert.equal(s.job(b).effort,'low');assert.equal(s.job(c).effort,'medium');
 assert.throws(()=>pinEffort(s,catalog,s.job(a),'xhigh'));
 pinEffort(s,catalog,s.job(b),'');assert.equal(s.job(b).effort,'medium');assert.equal(s.job(a).pin,null);
});

test('approval access covers intermediate edits and chat-only tasks cannot use file tools',t=>{
 const j=candidate();
 assert.equal(gate({...j,policy:JSON.stringify({...cfg,access:'edit',delivery:'intermediate'})},pass,cfg),'approval');
 const s=fixture(t),id=s.create('lab','Worker','Chat','Plan',null,'worker',null,{policy:JSON.stringify({access:'chat'})});
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 assert.throws(()=>editInTree(s,id,'list_files',{}),/No file access/);
});

import {reviewReason} from './integration.mjs';
test('guarded edits merge small tested work only, holding risky, unknown or retried changes',()=>{
 const task=candidate('goal'),policy={...cfg,access:'guarded',delivery:'goal'};
 const job=(changes={},phase='ask')=>({...task,phase,policy:JSON.stringify(policy),changes:JSON.stringify({...JSON.parse(task.changes),risk:'',...changes})});
 assert.equal(writable(job()),true);
 assert.equal(gate(job(),pass,cfg),'automatic');
 assert.equal(gate(job({},'worker'),pass,cfg),'automatic');
 for(const delta of [{risk:'large'},{risk:undefined},{sensitive:true},{rechecked:true},{revisions:['last']}]){
  assert.equal(gate(job(delta),pass,cfg),'approval');
 }
 assert.throws(()=>gate(job(),{...pass,status:'failed'},cfg));
 assert.equal(reviewReason(['game/play.gd'],'3\t2\tgame/play.gd','+speed = 2',false),'');
 for(const f of ['game/auth.js','project.godot','src/migrations/a.js'])assert.ok(reviewReason([f],'1\t0\t'+f,'',false));
 assert.ok(reviewReason(['src/game.js'],'251\t0\tsrc/game.js','',false));
 assert.ok(reviewReason(['src/game.js'],'2\t0\tsrc/game.js','+DROP TABLE items',false));
});
