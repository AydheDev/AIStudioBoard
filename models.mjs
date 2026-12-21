import {spawn} from 'node:child_process';
import {join,isAbsolute} from 'node:path';
import {existsSync,readdirSync,statSync} from 'node:fs';
import {createInterface} from 'node:readline';
// Start-menu launches may not inherit a PATH updated by WinGet.
export function cliPath(env=process.env){
 const local=env.LOCALAPPDATA;
 const paths=(env.PATH||'').split(';').map(s=>s.trim().replace(/^"(.*)"$/,'$1')).filter(isAbsolute).map(dir=>join(dir,'codex.exe'));
 if(env.APPDATA)paths.unshift(join(env.APPDATA,'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe'));
 if(local)paths.push(join(local,'Programs/OpenAI/Codex/bin/codex.exe'),
  join(local,'Microsoft/WinGet/Links/codex.exe'),
  join(local,'Microsoft/WinGet/Packages/OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe/codex.exe'));
 if(env.STUDIO_BOARD_CLI&&isAbsolute(env.STUDIO_BOARD_CLI))paths.push(env.STUDIO_BOARD_CLI);
 const found=paths.find(file=>{try{return existsSync(file)&&statSync(file).isFile()}catch{return false}});
 if(found||!local)return found;
 const bin=join(local,'OpenAI/Codex/bin');
 try{
  return readdirSync(bin,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^[a-f0-9]{16,64}$/i.test(e.name))
   .map(e=>join(bin,e.name,'codex.exe')).flatMap(file=>{
    try{const s=statSync(file);if(s.isFile())return [{file,mtime:s.mtimeMs}]}catch{}
    return [];
   }).sort((a,b)=>b.mtime-a.mtime)[0]?.file;
 }catch{return undefined}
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
  send({id:1,method:'initialize',params:{clientInfo:{name:'studio_dispatch',version:'0.6.20'},capabilities:{experimentalApi:true}}});
 });
}
