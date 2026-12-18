// Verify the packaged CLI in a clean profile. Never submit a model turn.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {strict as assert} from 'node:assert';
import {windowsDefaults,sessionArgs} from './session.mjs';
const home=mkdtempSync(join(tmpdir(),'studio-cli-'));
const cwd=join(home,'project');mkdirSync(cwd);
const args=sessionArgs('test','engine.cjs',home,false,true);
args[args.findIndex(arg=>arg.startsWith('mcp_servers='))]='mcp_servers={}';
const child=spawn(process.env.STUDIO_BOARD_CLI,args,{cwd,env:{...process.env,CODEX_HOME:home},windowsHide:true,stdio:['pipe','pipe','inherit']});
const timeout=setTimeout(()=>child.kill(),30000);
const send=(method,params,id)=>child.stdin.write(JSON.stringify({method,params,id})+'\n');
const lines=createInterface({input:child.stdout});
let verified=false;
try{
 send('initialize',{clientInfo:{name:'studio_test',version:'1.0.0'},capabilities:{experimentalApi:true}},1);
 for await(const line of lines){
  const m=JSON.parse(line);
  if(m.error)throw Error(m.error.message);
  if(m.id===1){send('initialized',{});send('config/read',{cwd,includeLayers:false},2)}
  if(m.id===2)send('thread/start',{cwd,ephemeral:true,config:windowsDefaults(m.result.config,true),approvalPolicy:'never',sandbox:'workspace-write'},3);
  if(m.id===3){
   console.log('CLI project permissions',m.result.sandbox);
   assert.equal(m.result.approvalPolicy,'never');
   assert.equal(m.result.sandbox.type,'workspaceWrite');
   assert.equal(m.result.sandbox.networkAccess,false);
   verified=true;break;
  }
 }
 assert.ok(verified);
}finally{clearTimeout(timeout);child.stdin.end();child.kill()}
