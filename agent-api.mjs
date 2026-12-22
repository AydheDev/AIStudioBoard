import {isArchived} from './project-archive.mjs';
import {automation,autonomousPolicy} from './runtime-access.mjs';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {open,root,roleSchema,active} from './store.mjs';
import {specialistPolicy,routeSpecialist} from './allocation.mjs';
import {history} from './economy.mjs';
import {settings,revision} from './policy.mjs';
import {requireGrant} from './full-access.mjs';
import {authorize} from './integration.mjs';
import {catalogForDispatch} from './models.mjs';

export const agentInstructions='For Studio Board projects and agents, use studio_board_list_projects, studio_board_list_agents and studio_board_create_agents directly. Never operate the desktop UI or edit the database. If the tools are unavailable, report that instead. Only create assignments on an explicit user request. Check existing roles first and reuse stable assignment keys on retry.';
const projectId=z.string().min(1).max(64);
const entry=z.object({
 key:z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/).describe('Stable assignment key unique to this project, e.g. ACE-01. Reuse it for retries.'),
 role:roleSchema,title:z.string().trim().min(1).max(110),brief:z.string().trim().min(1).max(5000),
 focus:z.enum(['implementation','verification','design','diagnosis']).optional(),risk:z.string().trim().max(200).optional(),
 complexity:z.enum(['routine','standard','complex']).default('standard'),
 delivery:z.enum(['read','intermediate','goal','milestone']).default('read')
}).strict();
const batch=z.array(entry).min(1).max(5);
const normalize=x=>x.trim().replace(/\s+/g,' ').toLowerCase();
function summary(j){
 const policy=JSON.parse(j.policy||'{}');
 return {id:j.id,role:j.role,title:j.title,status:j.status,model:j.model,effort:j.effort,
  access:policy.runtimeId?'autonomous':policy.access||'read',activity:j.activity||undefined,problem:j.problem||undefined};
}
function scope(s,source,pid){
 if(source){
  const j=s.job(source);
  if(j?.phase!=='ask'||j.status!=='running'||j.pid!==pid)throw Error('This Director can only assign work inside its active project.');
 }
 const p=s.project(pid);
 if(!p)throw Error('Unknown project. Use studio_board_list_projects first.');
 return p;
}
function config(s,pid,source){
 const cfg=settings(s).read(pid);
 if(source){
  cfg.cap=Math.min(cfg.cap,s.job(source)?.cap||cfg.cap);
  cfg.writes=false;
  const policy=JSON.parse(s.job(source)?.policy||'{}');
  if(policy.runtimeId)return autonomousPolicy(s,s.project(pid),cfg,policy.runtimeId);
  if(policy.access==='full'){
   cfg.grant=requireGrant(s,s.project(pid),policy).id;
   cfg.access='full';
  }
 }
 return cfg;
}
export function projects(s,source){
 const rows=source?[scope(s,source,s.job(source)?.pid)]:s.all('SELECT id,name FROM projects ORDER BY created');
 return rows.filter(p=>source||!isArchived(s,p.id)).map(p=>{
  const {cap,limit,writes,autonomy,access}=config(s,p.id,source);
  const runtime=automation(s,s.project(p.id)),auto=source?!!JSON.parse(s.job(source).policy||'{}').runtimeId:runtime.enabled;
  return {project_id:p.id,name:p.name,autonomous:auto,max_per_request:cap,parallel_limit:limit,implementation_enabled:auto||access==='full'||writes,autonomy:auto?'auto':autonomy};
 });
}
export function agents(s,pid,source){
 scope(s,source,pid);
 return s.all("SELECT id,role,title,status,model,effort,policy,activity,problem FROM jobs WHERE pid=? AND archived=0 AND phase IN ('custom','worker') ORDER BY rowid DESC LIMIT 100",pid).map(summary);
}
export function createAgents(s,pid,raw,catalog,source){
 const tasks=batch.parse(raw);
 return s.tx(()=>{
  const p=scope(s,source,pid),cfg=config(s,pid,source);
  if(!source&&isArchived(s,pid))throw Error('Restore the project in Manage projects before assigning new work.');
  if(tasks.length>cfg.cap)throw Error('Project limit is '+cfg.cap+' agents per request. Split the assignments into smaller batches.');
  if(new Set(tasks.map(t=>normalize(t.key))).size!==tasks.length)throw Error('Use distinct assignment keys.');
  const receipt=[],profile=history(s,pid);
  let base;
  for(const t of tasks){
   const key='agent:'+pid+':'+normalize(t.key);
   const digest=createHash('sha256').update(JSON.stringify({...t,key:normalize(t.key)})).digest('hex');
   const saved=s.one('SELECT value FROM settings WHERE name=?',key);
   if(saved){
    const {id,hash}=JSON.parse(saved.value);
    if(digest!==hash)throw Error('Assignment key '+t.key+' already exists with different details. Check existing assignments.');
    receipt.push({...summary(s.job(id)),key:t.key,created:false});continue;
   }
   const existing=s.all("SELECT id,role,title,status FROM jobs WHERE pid=? AND archived=0 AND phase IN ('custom','worker')",pid)
     .find(j=>normalize(j.role)===normalize(t.role)&&(active(j.status)||normalize(j.title)===normalize(t.title)));
   if(existing)throw Error('This assignment or active role already exists: '+existing.id+'. List agents before assigning more work.');
   if(s.one("SELECT count(*) n FROM jobs WHERE status IN ('running','queued','waiting','paused','approval')").n>=31)throw Error('Too many open tasks. Finish existing work first.');
   const runtime=!source&&t.delivery!=='read'&&automation(s,p);
   const effective=runtime?.enabled?autonomousPolicy(s,p,cfg,runtime.id):cfg;
   if(base===undefined&&effective.access!=='full')base=p.path?revision(p.path):null;
   const policy=specialistPolicy(effective,t,tasks);
   if(effective.access!=='full'&&t.delivery!=='read')Object.assign(policy,authorize(p.path,cfg,t.delivery,base));
   const plan=routeSpecialist(catalog,policy,t.role,profile);
   const id=s.create(pid,t.role,t.title,t.brief,null,'custom',null,{...plan,revision:policy.runtimeId?null:base,policy:JSON.stringify(policy)});
   s.q('UPDATE jobs SET apiMember=1 WHERE id=?',id);
   if(policy.autonomy==='supervised'){
    s.q("UPDATE jobs SET status='paused',prior='queued',activity='Awaiting your approval to start' WHERE id=?",id);
   }
   s.q('INSERT INTO settings(name,value) VALUES(?,?)',key,JSON.stringify({id,hash:digest}));
   s.event(id,'api','Assigned via Studio Board API · '+t.key,source||null);
   receipt.push({...summary(s.job(id)),key:t.key,created:true});
  }
  return {project_id:pid,assignments:receipt,supervised:receipt.some(j=>j.status==='paused'),next:receipt.some(j=>j.status==='paused')?'Review paused assignments in Studio Board Inbox before starting them.':'Studio Board runs queued assignments under its project limits when open.'};
 });
}
export function registerAgentTools(server,{store,source,catalog=catalogForDispatch}={}){
 function add(name,description,inputSchema,readOnlyHint,fn){
  server.registerTool(name,{description,inputSchema,annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false,idempotentHint:true},_meta:{ui:{visibility:['model']}}},async args=>{
   let s=store;
   try{
    if(!s){
     if(!existsSync(join(root,'studio.db')))throw Error('Open Studio Board once to initialize local projects.');
     s=open();
    }
    const result=await fn(s,args);
    return {content:[{type:'text',text:JSON.stringify(result)}]};
   }catch(e){return {isError:true,content:[{type:'text',text:e.message.slice(0,500)}]}}
   finally{if(!store)s?.db.close()}
  });
 }
 add('studio_board_list_projects','List local Studio Board projects and their assignment limits. Use this API instead of Computer Use.',{},true,s=>projects(s,source));
 add('studio_board_list_agents','List up to 100 recent specialists and their IDs, status and model for one project. Check before creating agents.',{project_id:projectId},true,(s,a)=>agents(s,a.project_id,source));
 add('studio_board_create_agents','Create Studio Board specialist assignments directly, only on explicit user request. Uses Codex allowance. Respect the project cap. Reuse keys on retry. Default read-only. Explicit implementation requests use the active autonomous grant or configured Git scope. Never use Computer Use for this.',{project_id:projectId,agents:batch},false,async(s,a)=>{
  scope(s,source,a.project_id);
  return createAgents(s,a.project_id,a.agents,await catalog(),source);
 });
}
