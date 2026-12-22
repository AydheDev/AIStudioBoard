import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {open} from './store.mjs';
import {guesthouse,validatePair} from './guesthouse.mjs';
import {agentGuests,registerGuestTool,guestWorker,pair} from './guest-queue.mjs';
import {names,validateWorkers,powershell,summarize} from './publicorder.mjs';
import {classify} from './guest-screen.mjs';

const binding={A:names[0],B:names[1],agents:true,observe:true,automate:true,profile:'publicorder',workers:true,privateServer:true,power:true,limit:4};
const frame={width:800,height:600,lines:[{x:10,y:20,text:'Join PublicOrder'}]};
function fake(){
 const state={requests:[],viewer:false,frame,targets:[...names,'Other'].map(name=>({name,id:name,kind:'windows',os:'windows',state:'running',capabilities:['observe','input','lifecycle']}))};
 const client=guesthouse(async work=>work(async(name,args)=>{
  state.requests.push({name,...args});
  if(state.down)throw Error('Guesthouse unavailable');
  if(name==='list_targets')return [{type:'text',text:JSON.stringify({targets:state.targets})}];
  if(name==='screenshot')return [{type:'image',data:Buffer.from([255,216,1,2,255,217]).toString('base64')}];
  return [];
 }),()=>{if(state.viewer)throw Error('takeover')},async()=>state.frame);
 return {client,state};
}
test('only fixed guest actions and approved Windows VMs reach Guesthouse',async()=>{
 const {client,state}=fake();
 assert.throws(()=>validatePair('A','a'));
 assert.throws(()=>validatePair('A','../B'));
 const run=(action,slot='A',args={})=>client.execute(binding,slot,action,()=>{},()=>{},args);
 await run('primary');
 assert.deepEqual(state.requests.at(-1).actions,[{type:'click',x:10,y:20}]);
 await assert.rejects(run('click','A',{x:800,y:0}));
 await assert.rejects(run('drag','A',{x:30,y:1,toX:800,toY:10}));
 await run('drag','A',{x:30,y:1,toX:350,toY:15});
 assert.deepEqual(state.requests.at(-1).actions,[{type:'drag',from_x:30,from_y:1,to_x:350,to_y:15,steps:20}]);
 await assert.rejects(run('shell'));
 await assert.rejects(run('capture','Other'));
 state.viewer=true;await assert.rejects(run('interact'),/takeover/);
 state.viewer=false;state.targets[0].kind='physical';await assert.rejects(run('capture'));
 state.targets[0].kind='windows';state.targets[0].state='off';await assert.rejects(run('capture'));
 await run('start');assert.equal(state.requests.at(-1).action,'start');
 state.targets[0].state='running';await run('capture');await run('stop');
 assert.equal(state.requests.at(-1).action,'stop');
 assert.equal(state.requests.filter(r=>r.name==='act').length,2);
 assert.ok(state.requests.every(r=>!r.target_id||r.target_id===names[0]));
 state.down=true;await assert.rejects(client.list(),/unavailable/);
});
test('sensitive screens never reach evidence or guest input',async()=>{
 const {client,state}=fake();
 for(const text of ['Password','User Account Control','Rockstar Sign in Password Verification code','Cfx Welcome back','account@example.com']){
  state.frame={lines:[{text}]};assert.ok(classify(state.frame).sensitive);
  await assert.rejects(client.execute(binding,'B','forward',()=>{},()=>assert.fail('private image')),/Private/);
 }
 assert.ok(!state.requests.some(r=>r.name==='act'));
});
test('worker receipt validation detects stale, crashed, duplicate and mismatched guests',()=>{
 const rows=names.map((vm,i)=>{
  const setup={vm,machine:'m'+i,version:'1',status:'Installed',localDrive:'C:\\'};
  return {setup,status:{...setup,at:new Date().toISOString(),workerPid:1,relayPid:2,auth:'Signed in',live:'publicorder_core live'}};
 });
 assert.equal(validateWorkers(rows).length,2);
 for(const change of [{at:'invalid'},{at:'2000-01-01'},{version:'old'},{machine:'m0'},{vm:names[0]},{workerPid:0}]){
  const copy=structuredClone(rows);Object.assign(copy[1].status,change);assert.throws(()=>validateWorkers(copy));
 }
 assert.throws(()=>powershell({}),/PowerShell/);
 const receipt={vm:names[1],role:'compare',exitCode:0,answer:'moved left, private account',live:'publicorder_core live'};
 assert.equal(summarize([receipt],'Compare',2)[0].judgment,'left');
 assert.ok(!JSON.stringify(summarize([receipt],'Compare',2)).includes('private'));
 assert.throws(()=>summarize([{...receipt,exitCode:1}],'Compare',2));
 assert.throws(()=>summarize([],'Network',2));
});
function fixture(t,secretFor,extraKit={}){
 const root=mkdtempSync(join(tmpdir(),'guest-test-')),s=open(root);
 const pid=s.addProject('PublicOrder',root);
 function create(phase='worker'){
  const id=s.create(pid,'QA','Verify','Check guests',null,phase,null,{cap:2,policy:'{"access":"read"}'});
  s.q("UPDATE jobs SET status='running' WHERE id=?",id);return id;
 }
 const id=create(),{client,state}=fake();
 const worker=guestWorker(s,root,j=>s.job(j)?.status==='running',client,{workers:()=>[],server:async()=>({Connected:4}),...extraKit},secretFor);
 const bind=(changes={})=>worker.bind({...binding,pid,...changes});
 function register(job=id,secret){
  const tools={};
  registerGuestTool({registerTool(name,details,call){tools[name.slice(11)]=call}},s,s.job(job),root,secret);
  return tools;
 }
 t.after(()=>{worker.close();s.db.close();rmSync(root,{recursive:true,force:true})});
 return {s,root,pid,id,worker,bind,register,state,create};
}
const body=r=>JSON.parse(r.content[0].text);
test('ordinary work on a VM-linked project gets no guest tools',async t=>{
 const {s,id,bind,register}=fixture(t);
 await bind();
 s.q("UPDATE jobs SET brief='Balance the game and reduce particle counts' WHERE id=?",id);
 assert.equal(agentGuests(s,s.job(id)),false);
 assert.deepEqual(Object.keys(register()),[]);
 s.q("UPDATE jobs SET brief='Verify on the assigned VMs' WHERE id=?",id);
 assert.equal(Object.keys(register()).length,12);
});
test('grants are project-specific, persist across restarts, and never follow a moved checkout',async t=>{
 const f=fixture(t),{s,pid,id,register,bind}=f;
 await bind({agents:false});assert.equal(Object.keys(register()).length,0);
 await bind();assert.equal(Object.keys(register()).length,12);
 const other=s.addProject('Other',f.root);
 assert.ok(!agentGuests(s,{...s.job(id),pid:other}));
 assert.ok(!agentGuests(s,{...s.job(id),policy:'{"access":"chat"}'}));
 const second=open(f.root);assert.equal(pair(second,pid).profile,'publicorder');second.db.close();
 s.q("UPDATE projects SET path='elsewhere' WHERE id=?",pid);assert.equal(Object.keys(register()).length,0);
});
test('a separate guest profile can use only its owner-selected app without the PublicOrder kit',async t=>{
 const {register,bind,worker,state}=fixture(t);
 state.targets[0].name=state.targets[0].id='Editor test';
 state.targets[1].name=state.targets[1].id='Browser test';
 await bind({A:'Editor test',B:'Browser test',profile:'guest',pin:3});
 const tools=register();
 assert.ok((await tools.launch_client({slot:'A',procedure:'account'})).isError);
 assert.ok((await tools.launch_client({slot:'B',procedure:'pinned',pin:9})).isError);
 const pending=tools.launch_client({slot:'B',procedure:'pinned'});worker.tick();
 assert.equal(body(await pending).status,'recorded');
 assert.equal(state.requests.at(-1).target_id,'Browser test');
 assert.deepEqual(state.requests.at(-1).actions,[{type:'hotkey',keys:['win','3']}]);
});
test('exclusive assignment leases, simultaneous guests, cancellation, and emergency stop',async t=>{
 const {id,create,register,worker,bind,state,pid,root}=fixture(t);
 await bind();
 const a=register(),b=register(create());
 const first=a.get_view({slot:'A'}),second=b.get_view({slot:'B'});
 assert.ok((await b.get_view({slot:'A'})).isError);
 worker.tick();const [ra,rb]=await Promise.all([first,second]);
 assert.equal(ra.content[1].type,'image');assert.equal(body(rb).slot,'B');
 const evidence=body(ra).evidence;
 assert.equal(JSON.parse(readFileSync(join(root,'GuesthouseEvidence',evidence,'run.json'))).frames.length,1);
 assert.ok((await b.test_results({evidence})).isError);
 assert.ok((await a.action({slot:'A',action:'forward',view:evidence,command:'calc.exe'})).isError);
 assert.ok((await b.get_view({slot:'A'})).isError);
 const pending=a.action({slot:'A',action:'forward',view:evidence});
 worker.release(id);worker.tick();assert.ok((await pending).isError);
 const next=b.get_view({slot:'A'});await worker.bind({pid,stop:true});worker.tick();assert.ok((await next).isError);
 assert.equal(worker.state()[0].leases.length,0);assert.ok(!state.requests.some(x=>x.name==='act'));
});
test('stale actions never replay, denied private server and observation do not fall through',async t=>{
 const {s,register,worker,bind,state}=fixture(t);
 await bind({privateServer:false,observe:false});
 const restricted=register();
 assert.ok((await restricted.client_status({})).isError);
 assert.ok((await restricted.get_view({slot:'A'})).isError);
 await bind();
 const tools=register();
 const stale=tools.get_view({slot:'A'});
 s.q("UPDATE guest_runs SET created=0");worker.tick();assert.ok((await stale).isError);
 const controller=new AbortController(),pending=tools.get_view({slot:'B'},{signal:controller.signal});
 controller.abort();assert.ok((await pending).isError);worker.tick();
 assert.ok(!state.requests.some(x=>x.name==='screenshot'));
});
test('host rejects a forged session before opening the controller',async t=>{
 const {bind,id,register,worker,state}=fixture(t,()=> 'correct-session');
 await bind();
 const bad=register(id,'wrong-session').get_view({slot:'A'});worker.tick();
 assert.match((await bad).content[0].text,/session expired/);
 assert.equal(state.requests.filter(r=>r.name==='screenshot').length,0);
 const ok=register(id,'correct-session').get_view({slot:'A'});worker.tick();
 assert.equal((await ok).content[1].type,'image');
});
test('launch limits, grant changes and host restart invalidate pending requests',async t=>{
 const {s,root,bind,register,worker,state}=fixture(t);
 await bind();
 const tools=register();
 const launch=tools.launch_client({slot:'A',procedure:'primary'});worker.tick();
 assert.match((await launch).content[0].text,/limit/);
 const pending=tools.start_vm({slot:'A'});await bind({power:false});worker.tick();
 assert.ok((await pending).isError);
 const next=register().get_view({slot:'A'});
 const restart=guestWorker(s,root,()=>true);
 restart.tick();assert.ok((await next).isError);restart.close();
 assert.ok(!state.requests.some(r=>r.name!=='list_targets'));
});
test('Director and specialist discover and call the bundled MCP across processes',{timeout:25000},async t=>{
 const {root,id,create,worker,bind,state}=fixture(t);
 await bind();
 const timer=setInterval(()=>worker.tick(),40);
 t.after(()=>clearInterval(timer));
 for(const job of [create('director'),id]){
  const agent=new Client({name:'studio-guest-test',version:'1'});
  try{
   await agent.connect(new StdioClientTransport({command:process.execPath,args:['engine.cjs','--mcp',job],env:{...process.env,STUDIO_BOARD_DATA:root}}));
   const {tools}=await agent.listTools();
   assert.equal(tools.filter(t=>t.name.startsWith('guesthouse_')).length,12);
   const inventory=await agent.callTool({name:'guesthouse_list_vms',arguments:{}});
   assert.deepEqual(body(inventory).observations.guests.map(g=>g.name),names);
   const answer=await agent.callTool({name:'guesthouse_get_view',arguments:{slot:'B'}});
   assert.equal(answer.content[1]?.type,'image',JSON.stringify(answer.content[0]));
   assert.equal(body(answer).slot,'B');
   assert.ok(!state.requests.some(x=>x.target_id===names[0]));
  }finally{worker.release(job);await agent.close()}
 }
});
test('reconnect a private relay only for the approved pair with automation, worker and private-server grants',async t=>{
 let calls=0;
 const {bind,register,worker,state}=fixture(t,undefined,{relay:async guard=>{guard();calls++;return {listening:true,recent:true}}});
 for(const permission of ['privateServer','workers','automate']){
  await bind({[permission]:false});
  assert.ok((await register().run_test({test:'Relay'})).isError);
 }
 assert.equal(calls,0);
 await bind();
 const tools=register();
 const pending=tools.run_test({test:'Relay'});worker.tick();
 assert.equal(body(await pending).observations.listening,true);
 state.targets[1].state='off';
 const offline=tools.run_test({test:'Relay'});worker.tick();
 assert.equal((await offline).isError,true);assert.equal(calls,1);
});
test('guest game keys, right clicks and unknown process counts',async()=>{
 const {client,state}=fake();
 await client.execute(binding,'B','right_click',()=>{},()=>{},{x:25,y:30});
 assert.deepEqual(state.requests.at(-1).actions,[{type:'click',x:25,y:30,button:'right'}]);
 await client.execute(binding,'A','map',()=>{},()=>{});
 assert.deepEqual(state.requests.at(-1).actions,[{type:'key',key:'m'}]);
 const rows=names.map(vm=>({vm,role:'network',exitCode:0,answer:'reachable',live:'publicorder_core live'}));
 rows[1].fiveMProcesses=0;
 assert.deepEqual(summarize(rows,'Network',1).map(x=>x.relatedProcesses),[null,0]);
});
