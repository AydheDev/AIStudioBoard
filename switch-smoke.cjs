// Two independent Codex processes. No user profile, model service or user chats.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline'),{randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const exe=process.env.STUDIO_BOARD_CLI,base=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(base,'sb-switch-'));
const children=[],env={...process.env,CODEX_HOME:dir};
for(const key of Object.keys(env))if(/^(OPENAI|CODEX_.*(KEY|TOKEN|AUTH|URL))/.test(key))delete env[key];
const server=require('node:http').createServer((req,res)=>{
 req.resume();
 if(!req.url.endsWith('/responses')){res.writeHead(404);res.end();return}
 res.writeHead(200,{'content-type':'text/event-stream'});
 const id=randomUUID(),item={id:randomUUID(),type:'message',status:'completed',role:'assistant',content:[{type:'output_text',text:'Fixture reply',annotations:[]}]};
 const emit=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n');
 emit('response.created',{response:{id,status:'in_progress',output:[]}});
 setTimeout(()=>{
  emit('response.output_item.done',{output_index:0,item});
  emit('response.completed',{response:{id,status:'completed',output:[item]}});res.end();
 },550);
});
async function client(name){
 const child=spawn(exe,['app-server','--stdio'],{cwd:dir,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 children.push(child);
 const callbacks=new Map(),events=[];let n=0;
 child.stderr.resume();child.stdin.on('error',()=>{});
 createInterface({input:child.stdout}).on('line',line=>{
  const m=JSON.parse(line);if(m.method)events.push(m);else callbacks.get(m.id)?.(m);
 });
 function send(method,params){return new Promise((ok,no)=>{
  const id=++n,t=setTimeout(()=>no(Error('Timeout '+method)),18000);
  callbacks.set(id,m=>{clearTimeout(t);callbacks.delete(id);m.error?no(Error(method+' '+m.error.message)):ok(m.result)});
  child.stdin.write(JSON.stringify({id,method,params})+'\n');
 })}
 await send('initialize',{clientInfo:{name,version:'1.0.0'},capabilities:{experimentalApi:true}});
 child.stdin.write('{"method":"initialized","params":{}}\n');
 return {child,send,events};
}
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 fs.writeFileSync(path.join(dir,'config.toml'),'model_provider="fixture"\nmodel="gpt-5.4"\n[model_providers.fixture]\nname="Fixture"\nwire_api="responses"\nbase_url="http://127.0.0.1:'+server.address().port+'/v1"\n');
 const a=await client('studio_owner'),b=await client('studio_monitor');
 const opts={cwd:dir,sandbox:'read-only',approvalPolicy:'never',modelProvider:'fixture'};
 const {thread}=await a.send('thread/start',{...opts,ephemeral:false});
 const threadId=thread.id,input=[{type:'text',text:'Answer with one word',text_elements:[]}];
 const first=await a.send('turn/start',{threadId,input});
 await delay(250);
 const params={...opts,threadId,excludeTurns:true};
 await assert.rejects(b.send('thread/resume',params),/active writer|is locked|in use by another/i);
 console.log('Same-thread writer conflict confirmed');
 const key=randomUUID();
 const add=await b.send('thread/queue/add',{threadId,input,clientUserMessageId:key});
 assert.equal(add.queuedSubmission.clientUserMessageId,key);
 for(let n=0;n<80&&!a.events.some(e=>e.method==='turn/completed');n++)await delay(150);
 const done=a.events.find(e=>e.method==='turn/completed');
 assert.equal(done?.params.turn.id,first.turn.id);
 assert.equal(done?.params.turn.status,'completed',JSON.stringify(done?.params.turn.error));
 let delivered=false;
 for(let n=0;n<100;n++){
  const page=await b.send('thread/turns/list',{threadId,itemsView:'full',limit:12,sortDirection:'desc'});
  const mine=page.data.filter(t=>t.items?.some(i=>i.type==='userMessage'&&i.clientId===key));
  assert.ok(mine.length<=1);
  if(mine[0]?.status==='completed'&&mine[0].items.some(i=>i.type==='agentMessage'&&i.text==='Fixture reply')){delivered=true;break}
  if(n===99)console.log('Fixture turn details',JSON.stringify(page.data.map(t=>[t.status,t.items?.map(i=>[i.type,i.clientId,i.text])])));
  await delay(150);
 }
 assert.ok(delivered,'Did not observe exactly one completed queue reply on the other connection');
 console.log('Cross-app reply matched by client ID');
 const list=await a.send('thread/queue/list',{threadId});
 console.log('Original turn completed, same-thread receipt verified, still queued:',list.data.length);
 if(list.data.length){
  assert.equal(list.data[0].clientUserMessageId,key);
  await a.send('thread/queue/delete',{threadId,queuedSubmissionId:list.data[0].id});
 }
 a.child.stdin.end();
 for(let n=0;n<90&&a.child.exitCode===null;n++)await delay(120);
 const reopened=await b.send('thread/resume',params);
 assert.equal(reopened.thread.id,threadId);
 console.log('Same thread reopened after release');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 for(const child of children)child.stdin.end();
 for(let n=0;n<100&&children.some(c=>c.exitCode===null);n++)await delay(100);
 for(const child of children)if(child.exitCode===null)child.kill();
 server.closeAllConnections();server.close();
 await delay(500);
 if(path.dirname(dir)===base&&path.basename(dir).startsWith('sb-switch-')){
  try{await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:300})}
  catch(e){if(!['EPERM','EBUSY','EACCES'].includes(e.code))throw e;console.warn('Windows still holds a fixture folder in the temporary directory. No user data was used.')}
 }
});
