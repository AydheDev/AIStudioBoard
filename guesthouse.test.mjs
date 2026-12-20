import test from 'node:test';
import assert from 'node:assert/strict';
import {Duplex} from 'node:stream';
import {createServer,createConnection} from 'node:net';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {open} from './store.mjs';
import {guesthouse,servicePipe,validatePair} from './guesthouse.mjs';
import {agentGuests,registerGuestTool,guestWorker} from './guest-queue.mjs';

const binding={A:'Public A',B:'Public B',server:'192.168.7.1:30120'};
const guests=['Public A','Public B','Other'].map(name=>({name,system:'windows',set_up:true,allow_mcp:true,state:'running'}));
const pipe=n=>servicePipe+'-mcp-'+String(n).padStart(16,'0');
function fake(options={}){
 const requests=[];
 let frame=0;
 function handle(path,r){
  requests.push({path,...r});
  if(path===servicePipe){
   assert.equal(r.protocol,2);
   if(r.ask==='status')return {answer:'status',protocol:options.version??2,machines:options.guests||guests};
   assert.equal(r.ask,'mcp_screen');
   if(options.deny)return {answer:'refused',reason:'Access denied'};
   return {answer:'mcp_screen',pipe:options.pipe??pipe(r.name==='Public A'?1:2)};
  }
  const reply={id:r.id,ok:true};
  if(r.op==='status')return {...reply,connected:true,linux:false,has_helper:!options.noHelper,width:800,height:600};
  if(r.op==='screenshot')return {...reply,width:800,height:600,frame_number:options.frozen?1:++frame,data:Buffer.from([255,216,1,2,255,217]).toString('base64')};
  assert.equal(r.op,'input');
  return {...reply,dispatched:r.actions.length};
 }
 async function dial(path){
  return new Duplex({read(){},write(buf,enc,cb){
   const line=JSON.stringify(handle(path,JSON.parse(buf.toString())))+'\n';
   setImmediate(()=>{this.push(line.slice(0,10));this.push(line.slice(10))});
   cb();
  }});
 }
 return {requests,handle,client:guesthouse(dial,async()=>{})};
}

test('Guesthouse Windows v2 uses guest-only pipes and fixed launch input',async()=>{
 const {requests,client}=fake();
 const frames=[];
 const result=await client.execute(binding,'B','launch',()=>{},label=>frames.push(label));
 assert.match(result,/requested/);assert.deepEqual(frames,['before','after']);
 assert.ok(requests.every(x=>x.path===servicePipe||x.path===pipe(2)));
 assert.ok(requests.every(x=>!x.out_path&&x.op!=='clipboard'&&x.ask!=='set_allow_mcp'));
 const inputs=requests.find(x=>x.op==='input').actions;
 assert.deepEqual(inputs[0].keys,['win','r']);
 assert.equal(inputs.filter(x=>x.type==='text').map(x=>x.text).join(''),'"%LOCALAPPDATA%\\FiveM for GTAV Enhanced\\FiveM.exe" cfx://connect/192.168.7.1:30120');
 assert.equal(inputs.at(-1).key,'enter');
});
test('Guesthouse rejects unwanted targets, stale displays and permission failures',async()=>{
 assert.throws(()=>validatePair('A','a',''));
 for(const addr of ['localhost:80','1.2.3.4:1','192.168.1.2:123&calc','10.0.0.1:65536'])assert.throws(()=>validatePair('A','B',addr));
 for(const options of [{version:1},{deny:true},{pipe:servicePipe},{pipe:'\\\\other\\pipe\\guesthouse-mcp-0123456789abcdef'},
   {guests:[{...guests[0],allow_mcp:false}]},{guests:[{...guests[0],state:'off'}]},{noHelper:true}]){
  const {client,requests}=fake(options);
  await assert.rejects(client.execute(binding,'A','launch',()=>{},()=>{}));
  assert.ok(requests.every(x=>x.op!=='input'));
 }
 const {client}=fake({frozen:true});
 await assert.rejects(client.execute(binding,'A','smoke',()=>{},()=>{}),/fresh/);
 await assert.rejects(client.execute(binding,'Other','capture'),/Invalid/);
 await assert.rejects(client.execute(binding,'A','type'),/Invalid/);
});
test('Guesthouse exchange over real local pipes with a simulated display',async t=>{
 const {handle}=fake();
 const sockets=new Set(),mapping=new Map();
 for(const path of [servicePipe,pipe(1)]){
  const local=process.platform==='win32'?'\\\\.\\pipe\\studio-test-'+randomUUID():join(tmpdir(),randomUUID()+'.sock');
  const server=createServer(sock=>{
   sockets.add(sock);sock.on('close',()=>sockets.delete(sock));sock.on('error',()=>{});
   let buffer='';
   sock.on('data',chunk=>{
    buffer+=chunk;
    if(buffer.endsWith('\n')){const r=JSON.parse(buffer);buffer='';sock.write(JSON.stringify(handle(path,r))+'\n')}
   });
  });
  server.listen(local);await once(server,'listening');mapping.set(path,local);
  t.after(()=>{for(const socket of sockets)socket.destroy();server.close()});
 }
 const client=guesthouse(async path=>{
  assert.ok(mapping.has(path));const socket=createConnection(mapping.get(path));await once(socket,'connect');return socket;
 },async()=>{});
 assert.match(await client.execute(binding,'A','smoke',()=>{},()=>{}),/passed/);
});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'guest-test-')),s=open(root);
 const pid=s.addProject('PublicOrder',root);
 const id=s.create(pid,'QA','Verify','Check guests',null,'worker',null,{policy:'{"access":"read"}'});
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 const {client,requests}=fake();
 const worker=guestWorker(s,root,job=>job===id,client);
 const tools={registerTool(name,details,call){this[name]=call}};
 const bind=agents=>worker.bind({...binding,pid,agents});
 const register=()=>registerGuestTool(tools,s,s.job(id),root);
 t.after(()=>{worker.close();s.db.close();rmSync(root,{recursive:true,force:true})});
 return {s,root,pid,id,worker,bind,register,tools,requests};
}
test('Studio host brokers isolated A and B requests for active opted-in agents and archives evidence',async t=>{
 const {s,root,id,worker,bind,register,tools,requests}=fixture(t);
 await bind(false);register();assert.equal(tools.publicorder_vm,undefined);
 await bind(true);register();
 assert.ok(!agentGuests(s,{...s.job(id),pid:'other'}));
 assert.ok(!agentGuests(s,{...s.job(id),policy:'{"access":"chat"}'}));
 const a=tools.publicorder_vm({slot:'A',action:'interact'});
 const b=tools.publicorder_vm({slot:'B',action:'capture'});
 const duplicate=await tools.publicorder_vm({slot:'A',action:'launch'});
 assert.match(duplicate.content[0].text,/busy/);
 assert.deepEqual(requests.map(x=>x.ask),['status','status']);
 worker.tick();
 const [ra,rb]=await Promise.all([a,b]);
 assert.equal(ra.content.length,3);assert.equal(rb.content.length,2);
 assert.equal(rb.content[1].mimeType,'image/jpeg');
 const dir=join(root,'GuesthouseEvidence',JSON.parse(ra.content[0].text).evidence);
 const manifest=JSON.parse(readFileSync(join(dir,'run.json')));
 assert.equal(manifest.guest,binding.A);assert.equal(manifest.frames.length,2);
 assert.deepEqual(requests.filter(x=>x.op==='input').map(x=>[x.path,x.actions]),[[pipe(1),[{type:'key',key:'e'}]]]);
 assert.ok(!requests.some(x=>x.name==='Other'));
 s.q("UPDATE jobs SET status='completed' WHERE id=?",id);
 assert.ok((await tools.publicorder_vm({slot:'A',action:'launch'})).isError);
});
test('Guesthouse queued actions expire on disconnect or restart without replay',async t=>{
 const {s,root,pid,worker,bind,register,tools,requests}=fixture(t);
 await bind(true);register();
 const pending=tools.publicorder_vm({slot:'A',action:'launch'});
 await worker.bind({pid,remove:true});worker.tick();
 assert.ok((await pending).isError);assert.deepEqual(requests.map(x=>x.ask),['status']);
 await bind(true);register();
 const next=tools.publicorder_vm({slot:'A',action:'launch'});
 guestWorker(s,root,()=>true).close();
 assert.ok((await next).isError);worker.tick();assert.deepEqual(requests.map(x=>x.ask),['status','status']);
});

test('Guesthouse MCP crosses the agent process boundary and returns only the requested guest evidence',{timeout:25000},async t=>{
 const {root,id,worker,bind,requests}=fixture(t);
 await bind(true);
 const agent=new Client({name:'studio-guest-test',version:'1'});
 const transport=new StdioClientTransport({command:process.execPath,args:['engine.cjs','--mcp',id],env:{...process.env,STUDIO_BOARD_DATA:root}});
 const timer=setInterval(()=>worker.tick(),60);
 try{
  await agent.connect(transport);
  const {tools}=await agent.listTools();
  assert.ok(tools.some(x=>x.name==='publicorder_vm'));
  const answer=await agent.callTool({name:'publicorder_vm',arguments:{slot:'B',action:'capture'}});
  assert.equal(answer.content[1]?.type,'image',JSON.stringify(answer.content[0]));
  assert.equal(JSON.parse(answer.content[0].text).slot,'B');
  assert.ok(!requests.some(x=>x.path===pipe(1)));
 }finally{clearInterval(timer);await agent.close()}
});
