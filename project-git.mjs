// Independent owner grants. The desktop decides which checkout and remote
// to use. Neither an MCP argument nor a project file can choose the host command.
import {randomUUID,createHmac} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as pause} from 'node:timers/promises';
import {realpathSync,lstatSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {z} from 'zod';
import {automation} from './runtime-access.mjs';
import {directWriter,requireGrant,grantFor} from './full-access.mjs';
import {git,revision} from './policy.mjs';

const setting=pid=>'project-git:'+pid;
const branch=z.string().min(1).max(160).regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/)
 .refine(v=>!v.includes('..')&&!v.includes('//')&&!v.endsWith('/')&&!v.endsWith('.')&&!v.split('/').some(p=>p.startsWith('.')||p.endsWith('.lock'))&&v!=='HEAD');
const expectedHead=z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const path=z.string().min(1).max(240).refine(v=>!/[\\:*?"<>|\x00-\x1f]/.test(v)&&v.split('/').every(p=>p&&!/[. ]$/.test(p)&&p.toLowerCase()!=='.git'));
const schemas={
 create:{branch,expectedHead,checkout:z.boolean().optional()},
 commit:{branch,expectedHead,files:z.array(path).min(1).max(80),message:z.string().trim().min(1).max(500).regex(/^[^\x00-\x1f]+$/)},
 push:{branch,expectedHead}
};
const spec=z.discriminatedUnion('operation',Object.entries(schemas).map(([op,input])=>z.object({operation:z.literal(op),...input}).strict()));
const commands={
 create:['git_create_branch','Create a local branch from HEAD. Set checkout true to work on the new branch. No reset or overwrite. Use the full current commit SHA.'],
 commit:['git_commit_files','Commit just the explicitly requested project files, including new files. Use relative paths with forward slashes, a one-line message, the current local branch and full HEAD SHA. Review the diff for private data first.'],
 push:['git_push_branch','Push the current committed branch to the same branch of the owner-approved HTTPS GitHub origin. Only on explicit request. Never force.']
};
export function initGit(db){
 db.exec('CREATE TABLE IF NOT EXISTS project_git_ops (id TEXT PRIMARY KEY,job TEXT,grantId TEXT,request TEXT,signature TEXT,created INTEGER,status TEXT,result TEXT)');
}
function gitGrant(s,p){
 const runtime=automation(s,p);
 return runtime.enabled?runtime:grantFor(s,p);
}
export function gitAccess(s,p){
 const row=p&&s.one('SELECT value FROM settings WHERE name=?',setting(p.id));
 const cfg=row&&JSON.parse(row.value);
 return cfg&&cfg.grant===gitGrant(s,p)?.id?cfg:null;
}
function remote(root){
 let url;
 try{url=git(root,['remote','get-url','--push','--all','origin'])}catch{}
 if(!/^https:\/\/github\.com\/[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(url||''))throw Error('Choose a single credential-free HTTPS GitHub origin for project pushes.');
 return url;
}
export function setGitAccess(s,m){
 const p=s.project(m.pid),grant=gitGrant(s,p)||requireGrant(s,p);
 if(m.folder!==p.path||typeof m.branches!=='boolean'||typeof m.push!=='boolean')throw Error('Review the project Git settings.');
 revision(grant.root);
 const origin=m.push?remote(grant.root):null;
 if(m.push&&m.origin!==origin)throw Error('The push destination changed. Review the project origin again.');
 const account=m.push?(m.account??origin.split('/')[3]):'';
 if(typeof account!=='string'||account&&!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(account))throw Error('Enter a GitHub username only, or leave it blank for the default account.');
 const cfg={grant:grant.id,id:randomUUID(),branches:m.branches,commits:m.commits===true,push:m.push,origin,account};
 s.q('INSERT OR REPLACE INTO settings(name,value) VALUES(?,?)',setting(p.id),JSON.stringify(cfg));
}
export function gitTarget(s,pid){
 const p=s.project(pid),grant=gitGrant(s,p)||requireGrant(s,p);
 try{return remote(grant.root)}catch{return null}
}
function allowed(s,id){
 const j=s.job(id);
 if(!j||!directWriter(j)||j.archived||j.status!=='running')throw Error('A running Full access Director or specialist assignment is required.');
 const p=s.project(j.pid),grant=requireGrant(s,p,JSON.parse(j.policy));
 const cfg=gitAccess(s,p);
 if(!cfg||cfg.grant!==grant.id)throw Error('Enable Git operations under project settings.');
 return {cfg,root:grant.root,pid:p.id};
}
const sign=(key,id,job,grant,raw)=>createHmac('sha256',key).update(JSON.stringify([id,job,grant,raw])).digest('hex');
export function registerGitTools(server,s,j,secret=process.env.STUDIO_HOST_SESSION){
 if(!secret||!directWriter(j))return;
 const {cfg}=allowed(s,j.id);
 for(const [operation,[tool,description]] of Object.entries(commands)){
  if(!cfg[{create:'branches',commit:'commits',push:'push'}[operation]])continue;
  server.registerTool(tool,{
   description,inputSchema:schemas[operation],
   annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:operation==='push'}
  },async(args,extra)=>{
   const id=randomUUID();
   try{
    if(allowed(s,j.id).cfg.id!==cfg.id)throw Error('Project Git permissions changed.');
    const raw=JSON.stringify(spec.parse({...args,operation}));
    s.q("INSERT INTO project_git_ops VALUES(?,?,?,?,?,?,'queued',NULL)",id,j.id,cfg.id,raw,sign(secret,id,j.id,cfg.id,raw),Date.now());
    for(let i=0;i<340;i++){
     await pause(200,undefined,{signal:extra?.signal});
     const row=s.one('SELECT status,result FROM project_git_ops WHERE id=?',id);
     if(row&&['done','blocked'].includes(row.status))return {isError:row.status==='blocked',content:[{type:'text',text:row.result}]};
    }
    throw Error('Git request timed out. Check branch status before retrying.');
   }catch(e){
    s.q("UPDATE project_git_ops SET status='blocked' WHERE id=? AND status IN ('queued','running')",id);
    return {isError:true,content:[{type:'text',text:e instanceof z.ZodError?'Invalid branch or commit.':e.message}]};
   }
  });
 }
}
async function execute(root,cfg,args,signal){
 const {branch:name,expectedHead,operation,checkout}=args;
 if(realpathSync(root)!==root||revision(root)!==expectedHead)throw Error('HEAD changed. Review the current commit.');
 let command;
 if(operation==='create'){
  if(!cfg.branches)throw Error('Branch creation disabled.');
  command=checkout?['switch','-c',name,expectedHead]:['branch','--no-track',name,expectedHead];
 }else if(operation==='commit'){
  if(!cfg.commits||git(root,['symbolic-ref','--short','HEAD'])!==name)throw Error('Commit disabled or current branch changed.');
  const files=[...new Set(args.files)],newFiles=[];
  const literal=(...params)=>git(root,['--literal-pathspecs',...params]);
  for(const file of files){
   const full=join(root,file);
   if(existsSync(full)&&(!lstatSync(full).isFile()||realpathSync(full)!==full))throw Error('Choose individual local files with their exact names.');
   if(!literal('ls-files','-z','--',file)){
    if(!existsSync(full))throw Error('Requested file is missing.');
    newFiles.push(file);
   }else if(literal('diff','--cached','--name-only','--',file)&&literal('diff','--name-only','--',file)){
    throw Error('A selected file has both staged and unstaged edits. Review it before committing.');
   }
  }
  if(signal.aborted||revision(root)!==expectedHead)throw Error('Project changed. Recheck HEAD.');
  if(newFiles.length)literal('add','--intent-to-add','--',...newFiles);
  command=['--literal-pathspecs','commit','--only','-m',args.message,'--',...files];
 }else{
  if(!cfg.push||checkout||remote(root)!==cfg.origin)throw Error('Git push disabled or origin changed.');
  if(git(root,['symbolic-ref','--short','HEAD'])!==name)throw Error('Only the current branch may be pushed.');
  command=[...(cfg.account?['-c','credential.username='+cfg.account]:[]),'-c','credential.interactive=never','-c','protocol.allow=never','-c','protocol.https.allow=always','-c','http.followRedirects=false',
   'push','--no-force','--no-follow-tags','--recurse-submodules=no','--porcelain',cfg.origin,expectedHead+':refs/heads/'+name];
 }
 try{
  await promisify(execFile)('git',['-c','core.hooksPath=NUL','-c','core.fsmonitor=false','-C',root,...command],
   {env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_ASKPASS:''},timeout:55000,windowsHide:true,signal});
 }catch(e){
  const msg=String(e.stderr||'');
  if(/non-fast-forward|fetch first|protected branch|GH006|GH013/i.test(msg))throw Error('Remote branch diverged or is protected. Push rejected without forcing.');
  if(/credential|authentication|username|password|403|permission to|repository not found/i.test(msg))throw Error('Git credentials or repository write permission unavailable for this Windows account.');
  if(/already exists/i.test(msg))throw Error('Branch already exists. No changes made.');
  throw Error('Git operation interrupted or rejected. Verify the working tree and remote before retrying.');
 }
 return JSON.stringify({operation,branch:name,commit:operation==='commit'?revision(root):expectedHead,checkedOut:!!checkout});
}
export function gitWorker(s,sessionFor,perform=execute){
 const running=new Map();
 s.q("UPDATE project_git_ops SET status='blocked',result='Studio restarted. Verify repository state.' WHERE status IN ('queued','running')");
 function stop(job){for(const item of running.values())if(!job||item.job===job)item.controller.abort()}
 async function run(row){
  let status='blocked',result;
  try{
   const {cfg,root,pid}=allowed(s,row.job),secret=sessionFor(row.job);
   if(!secret||cfg.id!==row.grantId||Date.now()-row.created>10000||sign(secret,row.id,row.job,row.grantId,row.request)!==row.signature)throw Error('Project Git request expired or access changed.');
   const args=spec.parse(JSON.parse(row.request));
   if([...running.values()].some(x=>x.root===root))throw Error('Another Git operation is active for this project.');
   const controller=new AbortController();
   running.set(row.id,{root,job:row.job,pid,controller});
   s.event(row.job,'git',args.operation==='push'?'Checking owner-approved Git push':args.operation==='commit'?'Checking selected project files':'Checking local branch creation');
   result=await perform(root,cfg,args,controller.signal);
   status='done';
  }catch(e){result=e.code||e instanceof z.ZodError?'Git request unavailable or invalid.':e.message}
  finally{
   running.delete(row.id);
   if(s.db.isOpen)s.q("UPDATE project_git_ops SET status=?,result=? WHERE id=? AND status='running'",status,result,row.id);
  }
 }
 return {stop,tick(){
  for(const [id,x] of running){
   if(!sessionFor(x.job)||!s.one("SELECT id FROM project_git_ops WHERE id=? AND status='running'",id))x.controller.abort();
  }
  for(const row of s.all("SELECT * FROM project_git_ops WHERE status='queued'")){
   if(s.q("UPDATE project_git_ops SET status='running' WHERE id=? AND status='queued'",row.id).changes)void run(row);
  }
 },revoke(pid){for(const x of running.values())if(x.pid===pid)x.controller.abort()}};
}
