import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {open} from './store.mjs';
import {settings} from './policy.mjs';
import {createAgents,projects,agents} from './agent-api.mjs';
const models=[{id:'qa-sol',default:true,efforts:['low','medium','high'],effort:'medium'}];
const task={key:'QA-01',title:'Check the intro',role:'Opening specialist',brief:'Describe the first scene.',complexity:'routine'};
function setup(t){
 const home=mkdtempSync(join(tmpdir(),'studio-api-')),s=open(home),pid='lab';
 const other=s.addProject('Other project');
 const source=s.create(pid,'Studio Director','Question','Assign reviewers',null,'ask');
 s.q("UPDATE jobs SET status='running' WHERE id=?",source);
 t.after(()=>{s.db.close();for(const f of readdirSync(home))if(f.startsWith('studio.db'))unlinkSync(join(home,f));rmdirSync(join(home,'playground'));rmdirSync(home)});
 return {home,s,other,source,pid};
}
test('Economical API assignments route per task without inheriting the Ask model',t=>{
 const {s,pid,source}=setup(t);
 settings(s).put(pid,{budget:2,askModel:'gpt-6.2-astra',askEffort:'high'});
 const catalog=[{...models[0],id:'gpt-6.3-astra'},{...models[0],id:'gpt-6.2-sol',default:false}];
 const result=createAgents(s,pid,[{...task,complexity:'standard'},{...task,key:'design',role:'Designer',title:'Persist',complexity:'complex',focus:'design',risk:'Incompatible save versions'}],catalog,source);
 assert.deepEqual(result.assignments.map(j=>[j.model,j.effort]),[['gpt-6.2-sol','medium'],['gpt-6.3-astra','medium']]);
});
test('Director dispatch is project scoped and checked again for a closed or non-Director source',t=>{
 const {s,other,source}=setup(t);
 assert.equal(projects(s).length,2);assert.equal(projects(s,source).length,1);
 assert.throws(()=>agents(s,other,source));
 assert.throws(()=>createAgents(s,other,[task],models,source));
 s.q("UPDATE jobs SET status='completed' WHERE id=?",source);
 assert.throws(()=>createAgents(s,'lab',[task],models,source));
 s.q("UPDATE jobs SET phase='worker',status='running' WHERE id=?",source);
 assert.throws(()=>createAgents(s,'lab',[task],models,source));
});
test('a supervised assignment stays paused, retains its project policy and does not duplicate on retry',t=>{
 const {s,source,pid}=setup(t);
 settings(s).put(pid,{autonomy:'supervised',cap:1,max:'low'});
 const request=()=>createAgents(s,pid,[task],models,source).assignments[0];
 const first=request(),again=request();
 assert.equal(first.status,'paused');assert.equal(first.id,again.id);assert.equal(again.created,false);
 assert.equal(JSON.parse(s.job(first.id).policy).max,'low');assert.equal(first.effort,'low');
 assert.equal(s.job(first.id).prior,'queued');assert.equal(agents(s,pid).length,1);
 assert.throws(()=>createAgents(s,pid,[{...task,title:'Changed task'}],models),/key/);
 assert.throws(()=>createAgents(s,pid,[{...task,key:'QA-02'}],models),/exists/);
 assert.throws(()=>createAgents(s,pid,[task,{...task,key:'QA-02'}],models),/limit/);
});
test('a rejected implementation rolls back the whole batch, and read-only jobs enter the ordinary scheduler',t=>{
 const {s,pid}=setup(t);
 const second={...task,key:'QA-02',role:'Verifier',delivery:'intermediate'};
 assert.throws(()=>createAgents(s,pid,[task,second],models),/trusted/);
 assert.equal(agents(s,pid).length,0);
 const result=createAgents(s,pid,[task,{...second,delivery:'read'}],models);
 assert.equal(result.assignments.length,2);
 assert.ok(result.assignments.every(j=>j.created&&j.status==='queued'&&s.job(j.id).phase==='custom'));
 assert.throws(()=>createAgents(s,pid,[{...task,overrides:{writes:true}}],models));
});
test('packaged MCP exposes assignment API to Director and hides it from specialists',async t=>{
 const {home,s,source}=setup(t);
 const custom=s.create('lab','Worker','Review','Review');
 const chat=s.create('lab','Director','Chat','Discuss',null,'ask');
 s.q("UPDATE jobs SET status='running',policy=? WHERE id=?",JSON.stringify({askAccess:'chat'}),chat);
 settings(s).put('lab',{writes:true});
 assert.equal(projects(s,source)[0].implementation_enabled,false);
 assert.throws(()=>createAgents(s,'lab',[{...task,delivery:'goal'}],models,source));
 for(const id of [source,custom,chat]){
  const client=new Client({name:'test',version:'1.0.0'});
  try{
   await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./engine.cjs',import.meta.url)),'--mcp',id],env:{STUDIO_BOARD_DATA:home}}));
   const available=(await client.listTools()).tools;
   if(id===chat)assert.deepEqual(available.map(t=>t.name).sort(),['inbox','read_attachment','suggest_replies']);
   const tools=available.filter(t=>t.name.startsWith('studio_board_'));
   assert.equal(tools.length,id===source?3:0);
   if(id===source){
    const r=await client.callTool({name:'studio_board_list_projects',arguments:{}});
    assert.deepEqual(JSON.parse(r.content[0].text).map(p=>p.project_id),['lab']);
   }
  }finally{await client.close()}
 }
});
