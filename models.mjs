import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {createInterface} from 'node:readline';
export function cliPath(){
 const pkg=join(process.env.APPDATA,'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe');
 if(existsSync(pkg))return pkg;
 return (process.env.PATH||'').split(';').map(dir=>join(dir,'codex.exe')).find(existsSync);
}
export function modelOptions(models){
 return models.data.filter(m=>!m.hidden).map(m=>({id:m.model,label:m.displayName,default:m.isDefault,effort:m.defaultReasoningEffort,efforts:m.supportedReasoningEfforts.map(e=>e.reasoningEffort)}));
}
// Only initialize and list models. No chat, user prompt, workspace or tool call.
export function catalogForDispatch(){
 const exe=cliPath();
 if(!exe)throw Error('Codex CLI unavailable.');
 return new Promise((resolve,reject)=>{
  const child=spawn(exe,['app-server','--stdio','--disable','plugins','-c','mcp_servers={}'],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  let done=false;
  const timer=setTimeout(()=>finish(),10000);
  function finish(options){
   if(done)return;
   done=true;clearTimeout(timer);child.stdin.end();child.kill();
   if(options?.length)resolve(options);else reject(Error('Cannot check the Codex model catalog. No assignments submitted.'));
  }
  const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
  child.once('error',()=>finish());child.once('close',()=>finish());child.stdin.on('error',()=>finish());
  createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
   if(done)return;
   try{
    const m=JSON.parse(line);
    if(m.error)return finish();
    if(m.id===1){send({method:'initialized',params:{}});send({id:2,method:'model/list',params:{limit:100}})}
    else if(m.id===2)finish(modelOptions(m.result));
   }catch{finish()}
  });
  send({id:1,method:'initialize',params:{clientInfo:{name:'studio_dispatch',version:'0.6.2'},capabilities:{experimentalApi:true}}});
 });
}
