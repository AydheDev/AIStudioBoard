import {vmBinding} from './vm-tests.mjs';
import {join,basename,resolve,dirname} from 'node:path';
import {homedir} from 'node:os';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {git,revision} from './policy.mjs';

const check=(ok,message)=>{if(!ok)throw Error(message)};
const parts=text=>text.split('\0').filter(Boolean);
const same=(a,b)=>realpathSync(a).toLowerCase()===realpathSync(b).toLowerCase();
const branch=dir=>git(dir,['symbolic-ref','--short','HEAD']);
const committed=dir=>!git(dir,['status','--porcelain','--untracked-files=all','--ignore-submodules=none']);
const managed=join(homedir(),'.codex','worktrees');
export const delivery=j=>JSON.parse(j.policy||'{}').delivery;
export function writable(j){
 const policy=JSON.parse(j.policy||'{}');
 if(policy.access==='chat'||policy.access==='read')return false;
 if(j.phase==='ask')return ['edit','guarded'].includes(policy.access)&&policy.delivery==='goal'&&policy.writes===true;
 return ['custom','worker'].includes(j.phase)&&['intermediate','goal','milestone'].includes(policy.delivery);
}
export const info=j=>JSON.parse(j.changes||'null');
export const message=e=>String(e.stderr||e.message||'Integration stopped').trim().slice(0,460);
export const expectedPath=(repo,id)=>join(managed,'studio-'+id,basename(repo));
export function parseScope(text){
 const list=[...new Set((text||'').split(',').map(x=>x.trim().replaceAll('\\','/').replace(/\/$/,'')).filter(Boolean))];
 check(list.length&&list.length<=30,'Specify the editable folders in project Settings.');
 for(const path of list)check(path==='@root'||path.split('/').every(s=>/^[\p{L}\p{N}_][\p{L}\p{N}_ .()@+-]*$/u.test(s)&&!/[. ]$/.test(s)),'Use relative folder names separated by commas, for example src, tests.');
 return list;
}
export function allowed(file,scope){
 const path=file.toLowerCase(),names=path.split('/');
 return !names.some(x=>!x||x.startsWith('.')||/[:\\\x00-\x1f]/.test(x)||/^(node_modules|vendor|secrets?|credentials)$/.test(x))&&
  !/\.(pem|pfx|key|p12|exe|dll|sys|com|lnk|cer|env)$/.test(path)&&
  scope.some(x=>x==='@root'?!path.includes('/'):path.startsWith(x.toLowerCase()+'/'));
}
function ready(repo,base,target){
 check(revision(repo)===base&&branch(repo)===target,'Target branch or commit changed. Inspect it before starting fresh.');
 check(committed(repo),'Target checkout is dirty. Preserve your work and try again when it is clean.');
 const dir=git(repo,['rev-parse','--absolute-git-dir']);
 check(!['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer','index.lock','BISECT_START'].some(x=>existsSync(join(dir,x))),'Finish the current Git operation first.');
}
export function authorize(repo,cfg,kind,base){
 check(['goal','milestone','intermediate'].includes(kind),'Choose the outcome of this change.');
 check(cfg.writes&&cfg.target&&cfg.test,'Configure a trusted project with a destination branch and test command in Settings.');
 check(cfg.availability!=='reserved','Tests are reserved. Select available, scheduled or request in project Settings.');
 ready(repo,base,cfg.target);
 const scope=parseScope(cfg.sparse);
 const dirs=scope.filter(x=>x!=='@root');
 for(const path of dirs){
  // A new project may not have its source folders yet. Reject files, links
  // and submodules at any tracked component of the proposed folder.
  let prefix='';
  for(const part of path.split('/')){
   prefix=prefix?prefix+'/'+part:part;
   const entry=git(repo,['ls-tree','-z',base,'--',prefix]);
   if(!entry)break;
   check(entry.startsWith('040000 tree '),'Choose a regular folder for '+path);
  }
 }
 return {delivery:kind,target:cfg.target,sparse:cfg.sparse,fullTest:cfg.fullTest,test:cfg.test,vmBinding:vmBinding(cfg),writes:true};
}
export function validateBinding(cfg,policy){
 check(cfg.writes&&vmBinding(cfg)===(policy.vmBinding||'')&&['target','sparse','test','fullTest'].every(k=>cfg[k]===policy[k]),'Project permissions, test or scope changed. Start a new task after review.');
}
// A returned candidate stays on its original isolated branch. Only the exact
// previously reviewed commits may sit between a new revision and its base.
export function reopenCandidate(repo,j,commit,cfg){
 const c=info(j);
 check(j.status==='approval'&&c?.stage==='approval'&&c.commit===commit,'Review the current candidate again.');
 validateBinding(cfg,JSON.parse(j.policy));
 verifyCandidate(repo,j,c);
 ready(repo,c.base,c.target);
 return {...c,stage:'editing',revisions:[...(c.revisions||[]),commit],commit:null,checkId:null};
}
export function workspace(repo,j,cfg){
 const policy=JSON.parse(j.policy);
 validateBinding(cfg,policy);
 const data=info(j);
 if(data){verify(repo,j,data,data.revisions?.at(-1)||data.base);ready(repo,data.base,data.target);return data}
 authorize(repo,cfg,policy.delivery,j.revision);
 const path=expectedPath(repo,j.id),name='studio/task-'+j.id;
 check(!existsSync(path),'Task path is occupied. Check existing worktrees.');
 const scope=parseScope(policy.sparse);
 const entry={path,branch:name,base:j.revision,target:policy.target,kind:policy.delivery,scope,stage:'editing'};
 git(repo,['worktree','add','--no-checkout','-b',name,path,j.revision],{timeout:120000});
 const dirs=scope.filter(x=>x!=='@root');
 try{
  git(path,['sparse-checkout','set','--cone','--stdin'],{input:dirs.join('\n')+(dirs.length?'\n':''),timeout:120000});
  git(path,['checkout','--no-recurse-submodules',name],{timeout:120000});
  verify(repo,j,entry,j.revision);
  check(committed(path),'The new worktree contains unexpected changes.');
 }catch(e){throw Error('Worktree kept at '+path+'. '+message(e))}
 return entry;
}
function verify(repo,j,c,head){
 check(c.path===expectedPath(repo,j.id)&&c.branch==='studio/task-'+j.id&&c.base===j.revision&&c.kind===delivery(j),'Unexpected worktree identity.');
 check(!lstatSync(c.path).isSymbolicLink()&&!lstatSync(dirname(c.path)).isSymbolicLink()&&
  same(git(c.path,['rev-parse','--path-format=absolute','--git-common-dir']),git(repo,['rev-parse','--path-format=absolute','--git-common-dir'])),'Worktree location changed.');
 check(revision(c.path)===head&&branch(c.path)===c.branch,'The task branch changed unexpectedly.');
}
// Re-evaluate the real candidate at merge, even if its saved preview was truncated.
export function reviewReason(files,numstat,patch,sensitive){
 if(sensitive)return 'Deletion, binary file, dependency or build change';
 if(files.length>8||patch.length>30000)return 'Large change set';
 let lines=0,removed=0;
 for(const row of numstat.trim().split('\n')){
  const [add,del]=row.split('\t');
  if(!/^\d+$/.test(add)||!/^\d+$/.test(del))return 'Unknown diff size';
  lines+=Number(add)+Number(del);removed+=Number(del);
 }
 if(lines>250||removed>60)return 'Large rewrite';
 if(files.some(f=>/(^|[\/._-])(auth\w*|security|permissions?|policies|policy|credentials?|secrets?|migrations?|schema|database|deploy\w*|install\w*|release\w*|config\w*|settings|manifest|billing|payments?|ci|build|dockerfile|makefile|cmakelists|requirements|dependencies|plugins?|project\.godot)([\/._-]|$)|\.(sql|toml|ini|cfg|ya?ml|gradle|json|xml|sh|psm1|vbs)$/i.test(f)))return 'Project configuration, security, data or release files';
 if(/^[+-](?![+-]{2}).*\b(drop\s+(?:table|database)|truncate\s+table|delete\s+from|remove-item|unlink(?:sync)?|rmdir|rmtree|rm\s+-\w*f|git\s+(?:reset|clean|push)|chmod|icacls|child_process|subprocess|invoke-expression|exec(?:sync)?|password|api[_-]?key|access[_-]?token|authorization)\b/im.test(patch))return 'Potentially destructive or privileged operation';
 return '';
}
function inspectDiff(dir,scope,range){
 const diff=(...args)=>git(dir,['diff','--no-ext-diff','--no-textconv','--no-renames',...args,...range,'--']);
 const files=parts(diff('--name-only','-z'));
 check(files.length&&files.length<=150,'Expected between 1 and 150 changed files. Check the task branch.');
 for(const f of files)check(allowed(f,scope),'Change outside approved scope or protected file: '+f);
 const raw=parts(diff('--raw','-z')).filter((_,i)=>i%2===0);
 check(raw.every(x=>/^:(?:000000|100644|100755) (?:000000|100644|100755) /.test(x)),'Submodules and symbolic links require manual integration.');
 try{diff('--check')}catch(e){
  // Git reports path:line diagnostics on stdout. Exclude the added source lines.
  const detail=String(e.stdout||'').split(/\r?\n/).filter(line=>/:\d+:/.test(line)&&!line.startsWith('+')).slice(0,6).join('\n');
  throw Error('Git check failed before merge. '+(detail||String(e.stderr||'').trim()||'Check the staged diff for whitespace or conflict markers.'));
 }
 const stats=diff('--stat');
 const patch=diff('--unified=3');
 const numstat=diff('--numstat');
 const sensitive=raw.some(x=>x.endsWith(' D'))||numstat.split('\n').some(line=>line.startsWith('-\t'))||
  files.some(f=>/(^|\/)(package(-lock)?\.json|.*\.(csproj|targets|props|sln|ps1|bat|cmd|sh)|.*lock|verification\/|verify-source\.mjs|autoupdate\.cs)/i.test(f));
 const risk=reviewReason(files,numstat,patch,sensitive);
 return {files,risk,stats:stats.slice(0,5000),patch:patch.slice(0,30000),truncated:patch.length>30000,sensitive};
}
export function commitChanges(repo,j,cfg){
 const c=info(j),policy=JSON.parse(j.policy);
 validateBinding(cfg,policy);verify(repo,j,c,c.revisions?.at(-1)||c.base);
 check(c.stage==='editing','No editable branch.');
 // Edit permission does not require an Ask turn to change anything.
 if(j.phase==='ask'&&!c.revisions?.length&&committed(c.path)){
  if(!git(c.path,['ls-files','--others','--ignored','--exclude-standard'])){
   git(repo,['worktree','remove',c.path],{timeout:120000});
   if(git(repo,['rev-parse','refs/heads/'+c.branch])===c.base)git(repo,['branch','-d',c.branch]);
  }
  return null;
 }
 const scope=parseScope(policy.sparse);
 const files=parts(git(c.path,['ls-files','-z','--others','--exclude-standard']));
 for(const f of files)check(allowed(f,scope),'Untracked file outside editable folders: '+f);
 git(c.path,['add','-A','--','.']);
 const before=inspectDiff(c.path,scope,['--cached',c.base]);
 const tree=git(c.path,['write-tree']);
 git(c.path,['commit','-m','Studio Board · '+j.title.slice(0,85)],{hooks:true,timeout:120000});
 const commit=revision(c.path);
 check(git(c.path,['rev-parse',commit+'^{tree}'])===tree,'A Git hook changed the proposed commit. Review the task branch.');
 const candidate={...c,...before,commit,stage:'testing'};
 verifyCandidate(repo,j,candidate);
 return candidate;
}
export function verifyCandidate(repo,j,c){
 const policy=JSON.parse(j.policy);
 verify(repo,j,c,c.commit);
 check(c.target===policy.target,'The configured target changed.');
 let parent=c.base;
 for(const commit of [...(c.revisions||[]),c.commit]){
  check(/^[a-f0-9]{40,64}$/.test(commit)&&git(c.path,['show','-s','--format=%P',commit])===parent,'Unexpected commit in the task revision history.');
  parent=commit;
 }
 check(committed(c.path),'The candidate changed after commit. Review the worktree.');
}
export function testPath(s,cfg,checkRow,expand=false){
 const j=s.job(checkRow.task),c=info(j),repo=s.project(j.pid).path;
 validateBinding(cfg,JSON.parse(j.policy));
 check(c.stage==='testing'&&checkRow.revision===c.commit&&c.checkId===checkRow.id&&['waiting','paused'].includes(j.status),'This candidate is no longer queued.');
 verifyCandidate(repo,j,c);
 if(expand&&cfg.fullTest){
  git(c.path,['sparse-checkout','disable'],{timeout:240000});
  verifyCandidate(repo,j,c);
 }
 return c.path;
}
export function gate(j,test,cfg){
 const c=info(j),policy=JSON.parse(j.policy);
 validateBinding(cfg,policy);
 check(c.checkId===test?.id&&test?.task===j.id&&test.pid===j.pid&&test.revision===c.commit&&test.status==='passed','A passing test on this exact commit is required.');
 if(c.rechecked)return 'approval';
 if(policy.access==='guarded'){
  return ['worker','ask'].includes(j.phase)&&c.risk===''&&!c.sensitive&&!c.revisions?.length&&
   policy.autonomy!=='supervised'&&cfg.autonomy!=='supervised'&&c.kind===policy.delivery&&['goal','intermediate'].includes(c.kind)?'automatic':'approval';
 }
 return policy.access!=='edit'&&j.phase!=='ask'&&!c.revisions?.length&&c.kind==='intermediate'&&policy.delivery==='intermediate'&&!c.sensitive&&policy.autonomy!=='supervised'&&cfg.autonomy!=='supervised'?'automatic':'approval';
}
export function integrate(repo,j,cfg,test,approved=false){
 const c=info(j);
 const mode=gate(j,test,cfg);
 check((c.stage==='testing'&&mode==='automatic'&&j.status==='waiting')||(approved&&c.stage==='approval'&&j.status==='approval'),'Owner approval is required.');
 verifyCandidate(repo,j,c);
 const diff=inspectDiff(c.path,parseScope(cfg.sparse),[c.base,c.commit]);
 if(JSON.parse(j.policy).access==='guarded')check(!diff.risk||approved,'Review required: '+diff.risk);
 check(!diff.sensitive||approved,'Sensitive changes require approval.');
 ready(repo,c.base,c.target);
 git(repo,['merge','--ff-only','--no-overwrite-ignore','--no-edit',c.commit],{hooks:true,timeout:120000});
 check(revision(repo)===c.commit&&branch(repo)===c.target,'Check the target after merge.');
 let cleanup='Worktree kept for inspection';
 try{
  verifyCandidate(repo,j,c);
  if(!git(c.path,['ls-files','--others','--ignored','--exclude-standard'])){
   git(repo,['worktree','remove',c.path],{timeout:120000});
   cleanup='Worktree released';
   if(git(repo,['rev-parse','refs/heads/'+c.branch])===c.commit){
    git(repo,['branch','-d',c.branch]);cleanup+=' · local task branch removed';
   }
  }
 }catch{}
 return {...c,stage:'merged',approval:approved?'owner':'automatic',cleanup};
}
