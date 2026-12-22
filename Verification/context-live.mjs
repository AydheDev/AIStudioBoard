// Exercise the actual installed CLI and bundled MCP against a loopback-only
// Responses fixture, without live model turns or user profiles.
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {cliPath} from '../models.mjs';
import {sessionArgs,session} from '../session.mjs';
import {turnContext} from '../turn-context.mjs';
import {open} from '../store.mjs';
import {agentGuests} from '../guest-queue.mjs';

const home=mkdtempSync(join(tmpdir(),'studio-context-')),s=open(home);
const pid=s.addProject('Fixture',home),project=s.project(pid);
const policy=JSON.stringify({access:'full',autonomy:'auto',runtimeId:'test'});
s.q("INSERT INTO memory VALUES('note',?,?,'Owner',1)",pid,'PRIVATE_NOTE'.repeat(500));
s.q('INSERT INTO settings VALUES(?,?)','guesthouse:'+pid,JSON.stringify({pid,agents:true,path:home}));
const captures=[];
const server=createServer(async(req,res)=>{
 let text='';for await(const chunk of req)text+=chunk;
 if(!req.url.endsWith('responses')){res.writeHead(404);res.end();return}
 captures.push(JSON.parse(text));
 res.writeHead(200,{'content-type':'text/event-stream'});
 for(const event of [{type:'response.created',response:{id:'r1',status:'in_progress'}},{type:'response.output_item.done',item:{type:'message',id:'r1m',role:'assistant',content:[{type:'output_text',text:'ok'}]}},{type:'response.completed',response:{id:'r1',status:'completed'}}])res.write('event: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n');
 res.end();
});
server.listen(0,'127.0.0.1');await once(server,'listening');
writeFileSync(join(home,'config.toml'),'model_provider="fixture"\nmodel="gpt-5"\n[model_providers.fixture]\nname="Fixture"\nbase_url="http://127.0.0.1:'+server.address().port+'/v1"\nwire_api="responses"\n');
let thread;
try{
 for(const brief of ['First turn. '+'.'.repeat(4960)+' end of request.',process.env.TEST_BRIEF||'Second turn. Rebalance the game and update the graphics, models and audio.']){
  const id=s.create(pid,'Studio Director',brief.slice(0,75),brief,null,'ask',null,{policy,model:'gpt-5',effort:'low'});
  s.q("UPDATE jobs SET status='running',saved=?,thread=? WHERE id=?",thread?1:0,thread||null,id);
  const j=s.job(id);
  const {instructions,details}=turnContext(j,project,s,{guests:agentGuests(s,j)});
  const child=spawn(process.argv[2]||cliPath(),sessionArgs(id,resolve('engine.cjs'),home,false,true,true),{cwd:home,windowsHide:true,env:{...process.env,CODEX_HOME:home}});
  let error='',done=false;
  child.stderr.on('data',()=>{});
  const timer=setTimeout(()=>child.kill(),25000);
  session(child,{...j,instructions},home,j.brief+details,e=>{
   if(e.type==='thread.started')thread=e.thread_id;
   if(e.type==='turn.failed')error=e.error;
   if(e.type==='turn.completed')done=true;
  });
  await once(child,'exit');clearTimeout(timer);
  assert.ok(done,error||'Turn did not finish');
  const payload=captures.at(-1);
  const user=payload.input.filter(x=>x.role==='user').at(-1);
  assert.equal(user.content.map(c=>c.text).join(''),brief);
  assert.ok(payload.input.some(x=>x.role==='developer'&&x.content.some(c=>c.text===instructions)));
  assert.doesNotMatch(JSON.stringify(payload),/PRIVATE_NOTE|OLD_REPORT|guesthouse/i);
  console.log('PASS',j.saved?'resume':'start',brief.length,'characters sent unchanged,',instructions.length,'characters of Studio policy, no guest tools or history dumps');
  s.q("UPDATE jobs SET status='completed',phase='wrap',thread=?,result=? WHERE id=?",thread,'OLD_REPORT'.repeat(500),id);
 }
 assert.equal(captures.length,2);
}finally{
 server.closeAllConnections();server.close();s.db.close();
 rmSync(home,{recursive:true,force:true,maxRetries:4});
}
