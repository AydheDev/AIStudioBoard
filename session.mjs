import {runtimeAccess,verifyRuntime,autonomous} from './runtime-access.mjs';
import {directWriter} from './full-access.mjs';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';

const input=text=>[{type:'text',text,text_elements:[]}];
export const writerConflict=error=>/already has an active writer|thread .+ (?:is locked|is in use by another)/i.test(String(error));
export const conflictText='Another app owns this chat. Your message was saved here. Continue in the same chat when it is available.';
export function windowsDefaults(config,full){
 if(!full||process.platform!=='win32'||config.windows?.sandbox||config['windows.sandbox'])return {};
 return {windows:{sandbox:'unelevated'}};
}
export function sessionArgs(id,engine,root,chatOnly=false,full=false,host=false){
 const {mode}=runtimeAccess(root,full&&!chatOnly,host);
 const str=x=>JSON.stringify(x.replaceAll('\\','/'));
 const studio='{command='+str(process.execPath)+',args=['+str(engine)+',"--mcp",'+str(id)+'],env={STUDIO_BOARD_DATA='+str(root)+'},required=true}';
 return ['app-server','--stdio',...['multi_agent','plugins','apps','hooks','skill_mcp_dependency_install',...(chatOnly?['shell_tool','unified_exec','view_image']:[])].flatMap(f=>['--disable',f]),
  '-c','mcp_servers={studio='+studio+'}','-c','approval_policy="never"','-c','sandbox_mode="'+mode+'"',...(mode==='workspace-write'?['-c','sandbox_workspace_write={writable_roots=[],network_access=false,exclude_tmpdir_env_var=true,exclude_slash_tmp=true}']:[]),'-c',host?'web_search="live"':'web_search="disabled"'];
}
export function failureDetail(error,stderr,code,started){
 const msg=String(error||'');
 if(writerConflict(msg)||!started&&writerConflict(stderr))return conflictText;
 if(/thread.+not found|no rollout|thread.+missing/i.test(msg))return 'This saved chat is unavailable. Your message is saved here. No new conversation was created.';
 if(/usage limit|rate limit|quota|too many requests|429/i.test(msg))return 'Codex usage limit reached. Try again once your allowance resets.';
 if(/login|sign in|unauthorized|authentication|401\b/i.test(msg+' '+stderr))return 'Sign in to Codex again, then retry your message.';
 if(msg.startsWith('Codex permissions mismatch')||msg.startsWith('Guesthouse MCP'))return msg;
 if(/mcp.*fail|failed.*mcp|mcp server|mcpServerStatus/i.test(msg+' '+stderr))return 'Studio Board could not connect to its project tools. Restart Studio Board and retry.';
 if(msg==='Project write access unavailable')return 'Codex could not enable project writes. Check Windows sandbox settings or switch to Edit with approval.';
 if(/EACCES|EPERM|access (?:is )?denied|permission denied/i.test(msg))return 'Windows denied the operation. Check the working folder and Windows account permissions under Agent access.';
 if(/sandbox|approval.policy|permission.profile/i.test(msg))return 'Codex rejected this permission configuration. Open Agent access → Check runtime. Review machine policy if it persists.';
 if(/permissions|identity/i.test(msg))return 'Studio Board could not verify the chat or its permissions. The request stopped.';
 if(/timed out|timeout|network|connection|stream disconnected/i.test(msg))return 'The connection to Codex stopped responding. Check the chat before resending.';
 if(/model.*(?:not supported|does not exist|unavailable|not found)/i.test(msg))return 'The selected model is unavailable. Check your project’s model setting.';
 return started?'Codex stopped before returning a complete answer. Check the chat before retrying.':'Codex stopped while opening this chat'+(Number.isInteger(code)&&code!==0?' (exit '+code+')':'')+'. Your message is saved.';
}
export function session(child,j,cwd,brief,emit){
 let counter=0,threadId,turnId,closed=false,started=false,lastError='',timer,usage={},baseline;
 const pending=new Map(),waiting=[];
 let lastProgress=Date.now(),submitted=false;
 const operations=new Set();
 const write=m=>child.stdin.write(JSON.stringify(m)+'\n');
 const request=(method,params)=>new Promise((resolve,reject)=>{
  if(closed)return reject(Error('Session closed'));
  const id=++counter;
  const expires=setTimeout(()=>{pending.delete(id);reject(Error(method+' timed out'))},method==='turn/steer'?20000:60000);
  pending.set(id,(error,result)=>{
   pending.delete(id);clearTimeout(expires);
   if(error)reject(Error(error.message||'Request failed'));else resolve(result);
  });
  write({id,method,params});
 });
 function finish(error=''){
  if(closed)return;
  closed=true;
  if(error){lastError=error;emit({type:'turn.failed',error,usage})}
  for(const cb of pending.values())cb({message:'Session ended'});
  for(const w of waiting.splice(0))w.reject(Error('Turn ended before steering'));
  child.stdin.end();
  timer=setTimeout(()=>{if(child.exitCode===null)child.kill()},2200);
  timer.unref();
 }
 async function deliver(w){
  try{
   const id=turnId;
   const r=await request('turn/steer',{threadId,expectedTurnId:id,input:[...input(w.text),...w.files],clientUserMessageId:randomUUID()});
   if(r.turnId!==id)throw Error('Changed turn');
   w.resolve(id);
  }catch(e){w.reject(e)}
 }
 function steer(text,files=[]){
  return new Promise((resolve,reject)=>{
   if(closed||!text?.trim()||text.length>5000)return reject(Error('No live turn'));
   const w={text,files,resolve,reject};
   if(started)deliver(w);else waiting.push(w);
  });
 }
 function start(id){
  if(!id||closed||started)return;
  lastProgress=Date.now();
  started=true;turnId=id;
  emit({type:'turn.started',turnId});
  for(const w of waiting.splice(0))deliver(w);
 }
 function handle(m){
  if(closed)return;
  if(m.id!=null){
   if(m.method){write({id:m.id,error:{code:-32601,message:'Interactive permissions unavailable in Studio Board'}});return}
   pending.get(m.id)?.(m.error,m.result);return;
  }
  const p=m.params;
  if(!threadId||p?.threadId!==threadId)return;
  if(m.method==='turn/started'){start(p.turn?.id);return}
  if(!started||turnId!==(p.turnId||p.turn?.id))return;
  const t=p.item;
  if(m.method.startsWith('item/')||m.method==='thread/tokenUsage/updated')lastProgress=Date.now();
  if(m.method==='item/started'&&t?.id&&['commandExecution','mcpToolCall'].includes(t.type))operations.add(t.id);
  if(m.method==='item/completed'&&t?.id)operations.delete(t.id);
  switch(m.method){
   case 'thread/tokenUsage/updated':{
    const {last,total}=p.tokenUsage;
    if(!last||!total)break;
    if(!baseline)baseline=Object.fromEntries(['inputTokens','cachedInputTokens','outputTokens'].map(k=>[k,Math.max(0,total[k]-last[k])]));
    const value=k=>Math.max(0,total[k]-baseline[k])||0;
    usage={input_tokens:value('inputTokens'),cached_input_tokens:value('cachedInputTokens'),output_tokens:value('outputTokens')};break;
   }
   case 'item/started':
    if(t?.type==='commandExecution')emit({type:'item.started',item:{type:'command_execution'}});
    if(t?.type==='mcpToolCall')emit({type:'item.started',item:{type:'mcp_tool_call',server:t.server,tool:t.tool}});
    break;
   case 'item/completed':
    if(t?.type==='agentMessage'&&t.text) emit({type:'item.completed',item:{type:'agent_message',text:t.text,phase:t.phase}});
    break;
   case 'error':
    lastError=p.error?.codexErrorInfo==='contextWindowExceeded'?'contextWindowExceeded':p.error?.message||'Turn error';break;
   case 'turn/completed':
    if(p.turn.status==='completed'){emit({type:'turn.completed',usage});finish()}
    else finish(p.turn.error?.codexErrorInfo==='contextWindowExceeded'?'contextWindowExceeded':p.turn.error?.message||lastError||p.turn.status||'Turn failed');
    break;
  }
 }
 child.stdin.on('error',()=>finish('Codex input closed'));
 child.once('close',()=>{finish(lastError||'Codex process stopped');clearTimeout(timer)});
 createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
  let m;try{m=JSON.parse(line)}catch{return}
  try{handle(m)}catch(e){finish(e.message)}
 });
 async function open(){
  await request('initialize',{clientInfo:{name:'studio_runner',version:'0.8.2'},capabilities:{experimentalApi:true}});
  write({method:'initialized',params:{}});
  const {config}=await request('config/read',{cwd,includeLayers:false});
  const {command,args,env}=config.mcp_servers.studio;
  const restrictions={studio:{command,args,env:j.hostSession?{...env,STUDIO_HOST_SESSION:j.hostSession}:env,required:true,tool_timeout_sec:255}};
  // The Studio Git tool has a separate host-side grant.
  if(j.allowGitPush)restrictions.studio.tools={git_push_branch:{approval_mode:'approve'}};
  const full=directWriter(j);
  const host=autonomous(j),{mode,policy:sandboxPolicy}=runtimeAccess(cwd,full,host);
  const options={model:j.model,cwd,approvalPolicy:'never',sandbox:mode,config:{...windowsDefaults(config,full&&!host),mcp_servers:restrictions,model_reasoning_effort:j.effort}};
  const resume=!!(j.saved&&j.thread);
  if(!resume&&!j.handover&&(j.follow||j.saved||j.thread||['wrap','collect'].includes(j.phase)))throw Error('Saved thread not found');
  let opened;
  if(resume){
   try{opened=await request('thread/resume',{...options,threadId:j.thread,excludeTurns:true})}
   catch(e){
    if(!closed&&!started&&writerConflict(e.message))emit({type:'thread.locked'});
    throw e;
   }
  }else opened=await request('thread/start',{...options,ephemeral:false});
  verifyRuntime(opened,sandboxPolicy);
  emit({type:'runtime.verified',mode});
  threadId=opened.thread.id;
  if(!threadId||resume&&threadId!==j.thread)throw Error('Unexpected chat identity');
  emit({type:'thread.started',thread_id:threadId});
  const inventory=await request('mcpServerStatus/list',{threadId,serverName:'studio',limit:10});
  if(!inventory.data?.some(t=>t.name==='studio'&&t.tools?.inbox))throw Error('Studio MCP server failed to register tools.');
  if(j.expectGuests&&!inventory.data.some(t=>t.name==='studio'&&t.tools?.guesthouse_list_vms&&t.tools?.guesthouse_release_control))throw Error('Guesthouse MCP tools did not register for this assignment.');
  const reference=j.reference?await j.reference():'';
  if(closed)return;
  // Resume can retain an older developerInstructions value. Send only this
  // turn's compact rules. Never put notes, paths or user input in this item.
  if(j.instructions)await request('thread/inject_items',{threadId,items:[{type:'message',role:'developer',content:[{type:'input_text',text:j.instructions}]}]});
  if(closed)return;
  j.beforeSubmit?.();
  submitted=true;
  const result=await request('turn/start',{threadId,clientUserMessageId:j.id,input:[...input(brief+reference),...(j.attachmentInput||[])],model:j.model,effort:j.effort,cwd,approvalPolicy:'never',sandboxPolicy});
  start(result.turn.id);
 }
 open().catch(e=>finish(e.message));
 return {steer,get submitted(){return submitted},get progress(){return lastProgress},
  async health(){
   if(closed||!turnId)return 'opening';
   const page=await request('thread/turns/list',{threadId,itemsView:'notLoaded',limit:1,sortDirection:'desc'});
   const turn=page.data?.[0];
   if(turn?.id!==turnId||turn.status!=='inProgress')return 'unknown';
   return operations.size?'tool':'thinking';
  },get turnId(){return closed?null:turnId}};
}
