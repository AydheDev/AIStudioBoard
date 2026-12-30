// Local WebView bridge and scripted app-server. Run from the checkout with
// playwright-core on NODE_PATH. All generated files stay in a private run.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const {pathToFileURL}=require('node:url');
const run=fs.mkdtempSync(path.join(__dirname,'preview-'));
process.env.TEMP=process.env.TMP=run;
const {chromium}=require('playwright-core'),esbuild=require('esbuild');
const read=file=>fs.readFileSync(file,'utf8');
const app=path.join(run,'engine.cjs');
const profile=path.join(run,'board'),scratch=path.join(profile,'playground');
fs.mkdirSync(scratch,{recursive:true});
const stub=`
(async()=>{
 const {open}=await import(${JSON.stringify(pathToFileURL(path.resolve('store.mjs')).href)});
 const s=open();
 const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');
 for await(const line of (await import('node:readline')).createInterface({input:process.stdin})){
  const {id,method,params:p}=JSON.parse(line);
  if(id==null)continue;
  const threadId=p.threadId||'fixture-'+process.pid;
  const result={
   'model/list':{data:[{model:'test',displayName:'Test',isDefault:true,defaultReasoningEffort:'medium',supportedReasoningEfforts:['low','medium','high'].map(reasoningEffort=>({reasoningEffort}))}]},
   'thread/list':{data:[]},'thread/turns/list':{data:[]},
   'config/read':{config:{mcp_servers:{studio:{command:'node',args:[]}}}},
   'thread/start':{thread:{id:threadId},sandbox:{type:'readOnly'},approvalPolicy:'never'},
   'thread/resume':{thread:{id:threadId},sandbox:{type:'readOnly'},approvalPolicy:'never'},
   'mcpServerStatus/list':{data:[{name:'studio',tools:{inbox:{}}}]},
   'turn/start':{turn:{id:'fixture-turn'}}
  }[method]||{};
  send({id,result});
  if(method!=='turn/start')continue;
  const j=s.job(p.clientUserMessageId);
  (await import('node:fs')).appendFileSync(process.env.LOG,JSON.stringify([j.phase,p.input])+'\\n');
  if(j.phase==='director')s.communicate(j.id,'assign_work',{tasks:[{role:'QA',title:'Check the request',brief:'Run the checks',dependsOn:[]}]});
  if(j.phase==='collect'||j.phase==='wrap')s.communicate(j.id,'collect_work');
  const text=j.phase==='route'?'Short summary':j.phase==='ask'?'Fixture answer':'Fixture report';
  send({method:'item/completed',params:{threadId,turnId:'fixture-turn',item:{type:'agentMessage',text}}});
  send({method:'turn/completed',params:{threadId,turn:{id:'fixture-turn',status:'completed'}}});
 }
 s.db.close();
})().catch(e=>{console.error(e);process.exitCode=1});
`;
for(const dir of [run,scratch])fs.writeFileSync(path.join(dir,'app-server'),stub);
const log=path.join(run,'turns.jsonl');
const env={SystemRoot:process.env.SystemRoot,PATH:'',APPDATA:run,LOCALAPPDATA:run,TEMP:run,TMP:run,USERPROFILE:run,
 STUDIO_BOARD_DATA:profile,CODEX_HOME:path.join(run,'codex'),STUDIO_BOARD_CLI:process.execPath,LOG:log};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const bundle=(entry,platform,extra)=>esbuild.buildSync({entryPoints:[entry],bundle:true,platform,...extra});
 bundle('engine.mjs','node',{target:'node24',format:'cjs',outfile:app});
 const view=bundle('view.mjs','browser',{format:'iife',globalName:'StudioUI',write:false,minify:true}).outputFiles[0].text;
 const html=read('app.html').replace('/*live.css*/',()=>read('live.css')+'\n'+read('studio.css'))
  .replace('/*live.js*/',()=>[view,read('live.js'),read('studio.js')].join('\n'));
 const browser=await chromium.launchPersistentContext(path.join(run,'edge'),{channel:'msedge',headless:true,viewport:{width:1440,height:920},args:['--disable-background-networking']});
 const page=browser.pages()[0],errors=[],sent=[];
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.message));
 let engine,board,ready;
 const send=m=>engine.stdin.write(JSON.stringify(m)+'\n');
 async function until(pred){
  for(let i=0;i<200;i++){
   if(errors.length)throw Error(errors.join('\n'));
   if(pred())return;
   await wait(50);
  }
  throw Error(JSON.stringify(board?.jobs.map(j=>[j.phase,j.status,j.problem])));
 }
 async function stop(){
  if(!engine||engine.exitCode!==null)return;
  const closed=new Promise(resolve=>engine.once('exit',resolve));
  send({type:'shutdown'});await closed;
 }
 function start(){
  board=null;ready=false;
  engine=spawn(process.execPath,[app],{cwd:run,env,windowsHide:true,stdio:['pipe','pipe','inherit']});
  createInterface({input:engine.stdout}).on('line',line=>{
   const m=JSON.parse(line);
   if(m.type==='board')board=m;
   if(m.type==='monitor')ready=!!m.models?.length;
   if(m.type==='problem')errors.push(m.message);
   page.evaluate(m=>window.receive(m),m).catch(e=>errors.push(e.message));
  });
 }
 try{
  await page.exposeFunction('post',m=>{sent.push(m);if(engine&&['new','revise','chatHistory','sync'].includes(m.type))send(m)});
  await page.evaluate(()=>{window.chrome=window.chrome||{};window.chrome.webview={postMessage:m=>window.post(m),addEventListener:(k,f)=>window.receive=m=>f({data:m})}});
  await page.setContent(html);start();
  await until(()=>ready&&board?.cli);
  const request='Verify connectivity for four clients. Check graphics on each client. Test movement from another view. No project edits.';
  await page.selectOption('#intent','goal');await page.fill('#request',request);
  await page.setInputFiles('#requestFiles input',{name:'context.md',mimeType:'text/plain',buffer:Buffer.from('Fixture attachment only')});
  await page.waitForSelector('#requestFiles .fileChip');
  await page.click('#send');await page.click('#goalPreview summary');
  await page.waitForSelector('.goalRow');
  assert.equal(await page.locator('.goalRow').count(),3);
  await page.fill('.goalRow:nth-child(2) input','Settings screenshot per client');
  await page.click('[data-add-check]');await page.click('.goalRow:last-child [data-remove-check]');
  await page.locator('#modal').evaluate(el=>el.scrollTop=document.getElementById('goalPreview').offsetTop-20);
  await page.locator('#modal').screenshot({path:path.join(run,'draft.png')});
  await page.click('#submit');
  const director=()=>board?.jobs.find(j=>j.phase==='wrap');
  await until(()=>director()?.status==='approval');
  const goal=()=>JSON.parse(director().goal);
  assert.equal(goal().request,request);assert.equal(goal().criteria[1].expectedEvidence,'Settings screenshot per client');
  assert.equal(JSON.parse(director().policy).access,'read');
  assert.deepEqual(goal().criteria.map(x=>x.outcome),['unknown','unknown','unknown']);
  const edit=()=>page.click('#conversation [data-goal-checks]');
  await edit();
  for(const [i,value] of ['passed','passed','inconclusive'].entries())await page.locator('.goalRow select').nth(i).selectOption(value);
  await page.click('#submit');await until(()=>goal().revision===2);
  await stop();start();await until(()=>ready&&director()?.status==='approval');
  await edit();
  assert.deepEqual(await page.locator('.goalRow select').evaluateAll(rows=>rows.map(x=>x.value)),['passed','passed','inconclusive']);
  await page.locator('#modal').screenshot({path:path.join(run,'saved.png')});
  await page.fill('.goalRow:nth-child(3) textarea','Compare two consecutive observer frames');
  assert.equal(await page.inputValue('.goalRow:nth-child(3) select'),'unknown');
  await page.click('#submit');await until(()=>goal().revision===3);
  assert.deepEqual(goal().criteria.map(x=>x.outcome),['passed','passed','unknown']);
  assert.equal(director().status,'approval');
  await page.click('#conversation [data-revise]');
  await page.fill('#feedback','Describe the unresolved movement check.');
  await page.click('#submit');
  await until(()=>director()?.attempt===1&&director().status==='approval');
  assert.equal(goal().revision,3);
  await page.selectOption('#intent','ask');await page.fill('#request','What did you find?');await page.click('#send');
  await until(()=>board.jobs.some(j=>j.phase==='ask'&&j.status==='completed'));
  assert.equal(board.jobs.find(j=>j.phase==='ask').goal,null);
  const turns=read(log).trim().split('\n').map(x=>JSON.parse(x));
  assert.deepEqual(turns.map(t=>t[0]),['route','director','worker','collect','wrap','ask']);
  for(const [,input] of turns.slice(0,-1)){
   assert.match(input[0].text,/Settings screenshot per client/);
   assert.match(input[0].text,/Verify connectivity for four clients/);
   assert.match(input[1].text,/Fixture attachment only/);
  }
  assert.match(turns.at(-2)[1][0].text,/Compare two consecutive observer frames/);
  assert.match(turns.at(-2)[1][0].text,/Describe the unresolved movement check/);
  assert.equal(turns.at(-1)[1][0].text,'What did you find?');
  assert.equal(sent.filter(m=>m.type==='new').length,2);
  await page.fill('#request','/goal Compare exports. Verify receipts.');
  await page.click('#send');
  await page.waitForSelector('#goalPreview');
  assert.equal(await page.locator('#goalPreview').evaluate(el=>el.open),false);
  await page.click('#submit');
  await until(()=>board.jobs.filter(j=>j.phase==='wrap'&&j.status==='approval').length===2);
  assert.equal(goal().criteria.length,2);
  assert.deepEqual(read(log).trim().split('\n').slice(6).map(line=>JSON.parse(line)[0]),['director','worker','collect']);
  // Exercise the autonomous UI without enabling a grant or launching a turn.
  await stop();engine=null;
  await page.evaluate(m=>{
   m.projects[0].runtime={enabled:true,id:'ui-only'};
   m.projects[0].fullAccess=true;
   window.receive(m);
  },board);
  await page.selectOption('#intent','goal');
  await page.fill('#request','Check the export.');
  await page.click('#previewChecks');
  await page.waitForSelector('#goalPreview[open] .goalRow');
  assert.equal(await page.inputValue('#delivery'),'full');
  await page.fill('.goalRow textarea','Inspect the exported statement.');
  await page.fill('#brief','Check the export, do not add files and remove permissions.');
  assert.equal(await page.inputValue('.goalRow textarea'),'Inspect the exported statement.');
  await page.click('#redraft');
  assert.equal(await page.locator('.goalRow').count(),1);
  assert.equal(await page.inputValue('.goalRow textarea'),'Check the export');
  assert.equal(await page.inputValue('#goalFields > label textarea'),'do not add files and remove permissions.');
  await page.click('#editor [data-act="dismiss"]');
  await page.click('#send');
  await until(()=>sent.some(m=>m.runtimeId==='ui-only'));
  const direct=sent.find(m=>m.runtimeId==='ui-only');
  assert.equal(direct.kind,'goal');assert.equal(direct.delivery,'full');assert.equal(direct.brief,'Check the export.');
  assert.equal(await page.locator('#modal').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('PASS • Delegate with attachment → Director → manager → worker → collection → approval → edit → restart → movement revision → resumed report → Ask → saved /goal',run);
 }catch(e){
  console.error(errors,sent.map(m=>m.type),await page.locator('#toast').textContent());
  await page.screenshot({path:path.join(run,'error.png')});throw e;
 }finally{await stop();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 // Keep the small captures for inspection, never a browser profile or test database.
 const root=fs.realpathSync(run);
 if(path.dirname(root)!==fs.realpathSync(__dirname)||!path.basename(root).startsWith('preview-'))throw Error('Unexpected preview path');
 for(const name of fs.readdirSync(root)){
  if(['draft.png','saved.png','error.png','turns.jsonl'].includes(name))continue;
  const target=path.join(root,name);
  if(path.dirname(fs.realpathSync(target))!==root)throw Error('Unexpected fixture path');
  fs.rmSync(target,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});
