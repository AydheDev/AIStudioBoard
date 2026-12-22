// Confirm the installed MCP bundle reads project grants from this engine version.
// Requires an absolute path to the installed plugin's server.cjs. No model calls.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {setProjectArchive} from '../project-archive.mjs';
import {open} from '../store.mjs';
import {configureAutomation} from '../runtime-access.mjs';
const home=mkdtempSync(join(tmpdir(),'board-api-smoke-'));
const fixture=open(home);
const pid=fixture.addProject('Test game',home);
configureAutomation(fixture,fixture.project(pid),{path:home,expected:null,enabled:true});
fixture.db.close();
const client=new Client({name:'isolated-board-test',version:'1'});
try{
 await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve(process.argv[2])],env:{STUDIO_BOARD_DIR:home,STUDIO_BOARD_DATA:home}}));
 const call=async(name,args={})=>{
  const reply=await client.callTool({name,arguments:args});
  assert.ok(!reply.isError);
  return JSON.parse(reply.content[0].text);
 };
 const projects=await call('studio_board_list_projects');
 assert.equal(projects.length,2);
 const game=projects.find(p=>p.project_id===pid);
 assert.ok(game.autonomous&&game.implementation_enabled);
 assert.equal(game.autonomy,'auto');
 assert.equal(projects.find(p=>p.project_id==='lab').autonomous,false);
 assert.deepEqual(await call('studio_board_list_agents',{project_id:pid}),[]);
 const state=open(home);
 try{
  setProjectArchive(state,pid,true);
  assert.deepEqual((await call('studio_board_list_projects')).map(p=>p.project_id),['lab']);
  setProjectArchive(state,pid,false);
  assert.deepEqual((await call('studio_board_list_projects')).find(p=>p.project_id===pid),game);
 }finally{state.db.close()}
 console.log('PASS: project archive and restore reflected by plugin');
 console.log('PASS: installed plugin reads autonomous settings on the isolated project and preserves lab restrictions');
}finally{
 await client.close();
 rmSync(home,{recursive:true,force:true,maxRetries:4});
}
