import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const temp=mkdtempSync(join(tmpdir(),'studio-mcp-test-'));
process.env.STUDIO_BOARD_DATA=temp;
const {open}=await import('./store.mjs');
let s=open();
const other=s.addProject('Other game');
const one=s.create('lab','Game design','Rule','Define mechanics.');
const two=s.create('lab','QA','Read it','Verify the mechanics.',one);
const three=s.create(other,'Networking','Replication','Check the network.');
const four=s.create('lab','Shaders','Cloak shader','Choose a fade.');
const run=id=>s.q("UPDATE jobs SET status='running' WHERE id=?",id);
run(one);run(three);run(four);
const clients=[];
async function connect(id){
  const c=new Client({name:'test',version:'1.0.0'});
  await c.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./engine.cjs',import.meta.url)),'--mcp',id],env:{STUDIO_BOARD_DATA:temp}}));
  clients.push(c);
  return {list:()=>c.listTools(),async call(name,args={}){const r=await c.callTool({name,arguments:args});if(r.isError)throw Error(r.content[0].text);return JSON.parse(r.content[0].text)}};
}
const sender=await connect(one),qa=await connect(two),otherAgent=await connect(three),receiver=await connect(four);
test.after(async()=>{
  for(const c of clients)await c.close();
  s.db.close();
  for(const f of ['studio.db','studio.db-wal','studio.db-shm'])if(existsSync(join(temp,f)))unlinkSync(join(temp,f));
  rmdirSync(join(temp,'playground'));rmdirSync(temp);
});
test('MCP discovery exposes exactly seven scoped tools',async()=>{
  assert.deepEqual((await sender.list()).tools.map(t=>t.name).sort(),['ask_owner','inbox','list_tasks','publish_handoff','read_attachment','read_handoff','send_note']);
});
test('task discovery is isolated to a project',async()=>{
  const rows=await sender.call('list_tasks');
  assert.deepEqual(rows.map(x=>x.id).sort(),[two,four].sort());
  assert.equal((await otherAgent.call('list_tasks')).length,0);
});
test('a live note crosses two independent MCP processes',async()=>{
  await sender.call('send_note',{task_id:four,message:'Use a five-second fade.'});
  assert.equal((await receiver.call('inbox'))[0].message,'Use a five-second fade.');
  assert.equal((await otherAgent.call('inbox')).length,0);
});
test('a known task ID from a different project cannot receive notes or dependencies',async()=>{
  await assert.rejects(sender.call('send_note',{task_id:three,message:'Not allowed'}),/in this project/);
  assert.throws(()=>s.create(other,'QA','Check','Check',one),/this project/);
  assert.equal((await otherAgent.call('inbox')).length,0);
});
test('waiting agents and unrelated agents cannot retrieve the handoff',async()=>{
  const info=await sender.call('publish_handoff',{content:'Activation at second 21.'});
  assert.deepEqual(info.recipients,['QA']);
  await assert.rejects(qa.call('read_handoff'),/no longer active/);
  await assert.rejects(otherAgent.call('read_handoff'),/No completed/);
  assert.equal(s.job(two).received,0);
});
test('only a released handoff can be read, and a retry does not duplicate its receipt',async()=>{
  run(two);await assert.rejects(qa.call('read_handoff'),/No completed/);
  s.q("UPDATE jobs SET status='completed' WHERE id=?",one);
  assert.equal((await qa.call('read_handoff')).content,'Activation at second 21.');
  await qa.call('read_handoff');
  assert.equal(s.job(two).received,1);
  assert.equal(s.all("SELECT seq FROM events WHERE job=? AND kind='read'",two).length,1);
});
test('completed sessions cannot edit their messages',async()=>{
  await assert.rejects(sender.call('publish_handoff',{content:'Replacement'}),/no longer active/);
  assert.equal(s.job(one).packet,'Activation at second 21.');
});
test('an agent cannot impersonate a teammate through extra input fields',async()=>{
  await qa.call('send_note',{task_id:four,message:'Checking now',sender:three});
  assert.equal((await receiver.call('inbox'))[0].task_id,two);
});
test('a rejected assignment group rolls back both tasks',()=>{
  const before=s.all('SELECT id FROM jobs').length;
  assert.throws(()=>s.tx(()=>{s.create('lab','QA','Test','Check');s.create('lab','','Test','Check')}));
  assert.equal(s.all('SELECT id FROM jobs').length,before);
});
test('reopening the desktop store preserves the handoff and receipt',()=>{
  s.db.close();s=open();
  assert.equal(s.job(two).received,1);assert.equal(s.job(one).packet,'Activation at second 21.');
});
