import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,unlinkSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {open} from './store.mjs';
import {explainWaits} from './network.mjs';
import {saveFiles,jobFiles} from './attachments.mjs';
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
 saveFiles(f.s,id,[{kind:'paste',name:'notes.md',body:'a'.repeat(5500)}]);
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
