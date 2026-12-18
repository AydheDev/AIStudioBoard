import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,unlinkSync,rmdirSync,existsSync,readdirSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {hash,folderProject,parseEvents,classify} from './monitor.mjs';
import {open} from './store.mjs';
import {fleet,jobKey,filedJobs} from './fleet.mjs';
import {deviceLink,publicRow} from './devices.mjs';

const temp=mkdtempSync(join(tmpdir(),'studio-test-'));
let now=Date.now();
const key=randomBytes(32).toString('hex'),pcA=hash('PC A'),pcB=hash('PC B');
const task={id:hash('demo'),status:'running',at:now,title:'Check packet size',client:'IDE',action:'Command',
  note:'private-progress',thread:'private-thread-id',cwd:'private-folder',result:'private-result',brief:'private-brief',command:'private-command'};
const emit=(type,payload,when=now)=>JSON.stringify({timestamp:new Date(when).toISOString(),ordinal:23,type,payload});
const event=type=>emit('event_msg',{type});
const item=(type,extra={})=>emit('response_item',{type,...extra});
function cleanupDb(dir){
  for(const file of ['studio.db','studio.db-wal','studio.db-shm'])if(existsSync(join(dir,file)))unlinkSync(join(dir,file));
  rmdirSync(join(dir,'playground'));rmdirSync(dir);
}
test.after(()=>rmdirSync(temp));

test('start event overrides an interrupted label from a separate Codex process and expires after three minutes',()=>{
 const stream=[event('task_started'),item('function_call',{name:'exec_command',arguments:'private'})].join('\n');
 const state=parseEvents(stream);
 assert.equal(state.action,'Command');
 assert.equal(classify(state.mark,{status:'interrupted',completedAt:null},state.at,now),'running');
 assert.equal(classify(state.mark,null,state.at,now+180000),'stale');
 assert.equal(classify('',{status:'interrupted',completedAt:null},state.at,now),'unknown');
 assert.equal(classify('',{status:'completed',completedAt:now/1000},now,now),'completed');
 assert.equal(classify('',{status:'inProgress'},now,now),'running');
});
test('incremental events retain only public commentary and a category, and clear them on completion or abort',()=>{
 let state=parseEvents(event('task_started'));
 const message=(role,phase,text)=>item('message',{role,phase,content:[{type:'output_text',text}]});
 state=parseEvents([message('assistant','commentary','Preparing tests'),message('user','commentary','private prompt'),
 item('reasoning',{text:'private'}),item('custom_tool_call',{name:'apply_patch',input:'private'}),
 item('function_call_output',{output:'private'}),message('assistant','analysis','private')].join('\n'),state);
 assert.equal(state.note,'Preparing tests');assert.equal(state.action,'File edit');assert(!JSON.stringify(state).includes('private'));
 const closed=parseEvents(event('task_complete'),parseEvents(message('assistant','final_answer','Final result'),state));
 assert.equal(classify(closed.mark,null,closed.at),'completed');assert.equal(closed.note,'Final result');assert.equal(closed.action,'');
 const stopped=parseEvents(event('turn_aborted'),state);
 assert.equal(classify(stopped.mark,null,stopped.at),'interrupted');
 assert.equal(parseEvents(event('task_started'),closed).mark,'task_started');
});
test('folder matching favours the most specific project and respects directory boundaries',()=>{
 const ps=[{id:'studio',path:join(temp,'Studio')},{id:'game',path:join(temp,'Studio','Game')}];
 assert.equal(folderProject(join(temp,'Studio','Game','Assets'),ps),'game');
 assert.equal(folderProject(join(temp,'Studio','Game2'),ps),'studio');
 assert.equal(folderProject(join(temp,'StudioOther'),ps),'');
 assert.equal(folderProject('',ps),'');
});
test('a live task can move between projects and survive a restart without changing MCP permissions',()=>{
 const dir=join(temp,'group');
 let s=open(dir);
 try{
   const id=s.create('lab','QA','Check','Check packet size');
   const dest=s.addProject('Prototype'),peer=s.create(dest,'Networking','Peer','Inspect code');
   s.q("UPDATE jobs SET status='running'");
   const k=jobKey(s.device,id);
   s.fileTask(k,dest);
   s.db.close();s=open(dir);
   assert.equal(jobKey(s.device,id),k);
   const row=filedJobs(s,[s.job(id)])[0];
   assert.equal(row.pid,dest);assert.equal(row.origin,'lab');assert.equal(s.job(id).pid,'lab');
   assert.equal(s.communicate(peer,'list_tasks').length,0);
   assert.throws(()=>s.communicate(peer,'send_note',{task_id:id,message:'hello'}),/this project/);
   assert.throws(()=>s.create(dest,'QA','Test','Test',id),/this project/);
   s.fileTask(k,'auto');assert.equal(filedJobs(s,[s.job(id)])[0].pid,'lab');
   assert.throws(()=>s.fileTask(k,'missing'),/valid/);
 }finally{s.db.close();cleanupDb(dir)}
});
test('encrypted reports exclude unrelated history, raw paths, commands, notes, prompts, messages, results and thread IDs',()=>{
 const a=deviceLink(temp,key,pcA,'First'),b=deviceLink(temp,key,pcB,'Second');
 const packet=a.encode([task,{...task,id:hash('old'),status:'completed',title:'old private task'}],now);
 assert(!packet.includes('Check packet size'));assert(!packet.includes(key));
 const remote=b.decode(packet,a.filename,now);
 assert.deepEqual(remote.rows,[publicRow(task)]);assert(!JSON.stringify(remote).includes('private'));
 assert.deepEqual(Object.keys(remote.rows[0]).sort(),['action','at','client','id','status','title']);
 assert.notDeepEqual(a.encode([task],now),packet);
 assert.equal(publicRow({...task,action:'private',client:'private'}).action,'');
 assert.throws(()=>publicRow({...task,status:'<script>'}));
});
test('wrong keys, renamed snapshots, tampering, malformed packets and future timestamps are rejected',()=>{
 const a=deviceLink(temp,key,pcA,'First'),b=deviceLink(temp,key,pcB,'Second'),c=deviceLink(temp,randomBytes(32).toString('hex'),pcB,'Third');
 const packet=a.encode([task],now);
 assert.throws(()=>c.decode(packet,a.filename,now));
 assert.throws(()=>b.decode(packet,b.filename,now));
 assert.throws(()=>b.decode(Buffer.from('bad'),a.filename,now));
 assert.throws(()=>b.decode(packet,a.filename,now-60000));
 const copy=Buffer.from(packet);copy[20]^=1;
 assert.throws(()=>b.decode(copy,a.filename,now));
});
test('an active PC with an old event becomes stale and a missing device stops counting as active',()=>{
 const a=deviceLink(temp,key,pcA,'First'),b=deviceLink(temp,key,pcB,'Second');
 const packet=a.encode([task],now);
 assert.equal(b.decode(packet,a.filename,now+20000).rows[0].status,'running');
 const offline=b.decode(packet,a.filename,now+90001);
 assert(offline.offline);assert.equal(offline.rows[0].status,'offline');
 assert.equal(b.decode(a.encode([task],now+181000),a.filename,now+181000).rows[0].status,'stale');
});
test('short tasks seen between syncs are reported as finished, and expire after one hour',()=>{
 const a=deviceLink(temp,key,pcA,'First'),b=deviceLink(temp,key,pcB,'Second');
 a.observe([task],now);
 const done={...task,status:'completed'};
 assert.equal(b.decode(a.encode([done],now+5000),a.filename,now+5000).rows[0].status,'completed');
 assert.equal(b.decode(a.encode([done],now+3600001),a.filename,now+3600001).rows.length,0);
});
test('two independent local stores exchange encrypted reports, isolate project labels, reject tampering and disconnect',async()=>{
 const dirA=join(temp,'deviceA'),dirB=join(temp,'deviceB'),shared=join(temp,'sync');
 mkdirSync(shared);
 const a=open(dirA),b=open(dirB);
 let viewA,viewB,publishA,publishB;
 const f=fleet(a,null,x=>viewA=x,(_,notify)=>{publishA=notify;return ()=>{}});
 const g=fleet(b,null,x=>viewB=x,(_,notify)=>{publishB=notify;return ()=>{}});
 const settings={type:'pair',folder:shared,secret:key};
 const alpha=hash('alpha'),beta=hash('beta');
 try{
   publishA([{...task,id:alpha}],'');publishB([{...task,id:beta,title:'Check shader'}],'');
   assert.equal(viewA.paired,false);assert.deepEqual(readdirSync(shared),[]);
   await f.configure({...settings,name:'First'});await g.configure({...settings,name:'Second'});await f.sync();
   assert.equal(viewA.devices.length,2);assert.equal(viewB.devices.length,2);
   assert.equal(viewA.tasks.length,2);assert.equal(viewB.tasks.length,2);
   const foreign=viewA.tasks.find(x=>x.device===b.device);
   assert.equal(foreign.title,'Check shader');assert.equal(foreign.note,undefined);
   assert(!JSON.stringify(foreign).includes('private'));
   const pid=a.addProject('Game B');f.move(foreign.key,pid);
   await g.sync();await f.sync();
   assert.equal(viewA.tasks.find(x=>x.device===b.device).pid,pid);
   assert.equal(viewB.tasks.find(x=>x.device===b.device).pid,'');
   publishB([{...task,id:beta,title:'Check shader',status:'completed'}],'');await g.sync();await f.sync();
   assert.equal(viewA.tasks.find(x=>x.device===b.device).status,'completed');
   const files=readdirSync(shared);assert.equal(files.length,2);
   const path=join(shared,files.find(x=>x.endsWith(b.device+'.sbd')));
   const bytes=readFileSync(path);assert(!bytes.includes('Check shader'));bytes[13]^=1;writeFileSync(path,bytes);
   await f.sync();assert(viewA.syncError);assert.equal(viewA.devices.length,1);
   await g.sync();await f.sync();assert.equal(viewA.devices.length,2);assert.equal(viewA.syncError,'');
   await g.configure({type:'unpair'});await f.sync();assert.equal(viewA.devices.length,1);assert.equal(viewB.paired,false);
   await f.configure({type:'unpair'});assert.deepEqual(readdirSync(shared),[]);
 }finally{
   await f.configure({type:'unpair'});await g.configure({type:'unpair'});
   f.close();g.close();a.db.close();b.db.close();
   cleanupDb(dirA);cleanupDb(dirB);rmdirSync(shared);
 }
});

test('Director gets intact assistant Markdown while task cards and unrelated sessions stay compact',()=>{
 const dir=join(temp,'reply'),s=open(dir);
 let view,report;
 const f=fleet(s,null,x=>view=x,(_,notify)=>{report=notify;return ()=>{}});
 try{
  const id=s.create('lab','Studio Director','Roster','List agents');
  s.q("UPDATE jobs SET status='completed',ended=?,thread=?,saved=1,result='Earlier answer' WHERE id=?",now-3000,'chat',id);
  const head='**Specialists**\r\n\r\n| Agent | Status |\r\n|---|---|\r\n';
  const rows=Array.from({length:8},(_,i)=>'| ACE-0'+(i+1)+' | Created |').join('\n');
  const tail='\n\n'+('Extra context. '.repeat(40))+'\n\n**Waiting for review**\n\n~~~js\n  a();\n\tb();\n~~~';
  const msg=item('message',{role:'assistant',phase:'final_answer',content:[
    {type:'output_text',text:head+rows},{type:'output_text',text:tail}
  ]});
  const ev=parseEvents([event('task_started'),msg,event('task_complete')].join('\n'));
  report([{...task,...ev,thread:'chat'},{...task,...ev,thread:'other'}],'');
  const chat=view.tasks.find(t=>t.job===id);
  assert.equal(chat.external,true);
  assert.equal(chat.reply,head.replaceAll('\r\n','\n')+rows+tail);
  for(const row of view.tasks){
   assert.equal(row.note.length,600);
   assert.doesNotMatch(row.note,/[\r\n]/);
   assert.equal(publicRow(row).reply,undefined);
  }
  assert.equal(view.tasks.find(t=>!t.job).reply,undefined);
  report([{...task,...ev,thread:'chat',at:now-5000}],'');
  assert.equal(view.tasks[0].reply,undefined);
  assert.equal(parseEvents(event('task_started'),ev).note,'');
 }finally{f.close();s.db.close();cleanupDb(dir)}
});
