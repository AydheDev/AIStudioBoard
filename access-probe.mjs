import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {sessionArgs} from './session.mjs';
import {runtimeAccess,verifyRuntime} from './runtime-access.mjs';

// Only the CLI handshake. Never submit a prompt or run third-party tools.
export async function probeAccess(exe,cwd){
 if(!exe)return {ok:false,detail:'Codex CLI missing. Repair the Studio Board installation.'};
 let home,child,timer;
 try{
  home=mkdtempSync(join(tmpdir(),'studio-access-'));
  const args=sessionArgs('probe','engine.cjs',home,false,true,true).map(a=>a.startsWith('mcp_servers=')?'mcp_servers={}':a);
  child=spawn(exe,args,{cwd,env:{...process.env,CODEX_HOME:home},windowsHide:true,stdio:['pipe','pipe','ignore']});
  const exit=new Promise(resolve=>{child.once('error',resolve);child.once('close',resolve)});
  child.stdin.on('error',()=>{});
  timer=setTimeout(()=>child.kill(),20000);
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({method,params,id})+'\n');
  const {mode,policy}=runtimeAccess(cwd,true,true);
  send('initialize',{clientInfo:{name:'studio_access',version:'1'},capabilities:{experimentalApi:true}},1);
  for await(const line of createInterface({input:child.stdout})){
   const m=JSON.parse(line);
   if(m.error)throw Error('CLI rejected request');
   if(m.id===1){
    send('initialized',{});
    send('thread/start',{cwd,ephemeral:true,sandbox:mode,approvalPolicy:'never'},2);
   }
   if(m.id===2){
    verifyRuntime(m.result,policy);
    child.stdin.end();child.kill();await exit;
    return {ok:true,detail:'Codex accepted unrestricted files and network with no approval prompts. This isolated check sent no model turn.'};
   }
  }
  throw Error('CLI unavailable');
 }catch(e){
  return {ok:false,detail:e.message.startsWith('Codex permissions mismatch')?e.message:'Codex could not open an autonomous session. Check the folder, CLI installation and managed permission policy.'};
 }finally{
  clearTimeout(timer);child?.kill();
  if(home)try{rmSync(home,{recursive:true,force:true,maxRetries:3})}catch{}
 }
}
