import {realpathSync,statSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join,parse,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';

// Resolve the CLI, thread and turn policy together. A project grant alone never
// promotes an existing assignment to an unrestricted shell.
export function runtimeAccess(cwd,write,host=false){
 if(host&&!write)throw Error('Codex host access requires project edits.');
 if(host)return {mode:'danger-full-access',policy:{type:'dangerFullAccess'}};
 if(write)return {mode:'workspace-write',policy:{type:'workspaceWrite',writableRoots:[cwd],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true}};
 return {mode:'read-only',policy:{type:'readOnly',networkAccess:false}};
}
export function verifyRuntime(opened,expected){
 const actual=opened.sandbox;
 if(actual?.type!==expected.type||opened.approvalPolicy!=='never'||expected.type!=='dangerFullAccess'&&actual.networkAccess===true){
  const known=['readOnly','workspaceWrite','dangerFullAccess'];
  throw Error('Codex permissions mismatch. Requested '+expected.type+', received '+(known.includes(actual?.type)?actual.type:'unknown')+
   ' with '+(actual?.networkAccess?'network enabled':'default network policy')+'. Check the Codex sandbox and approval settings. No turn started.');
 }
}
export function hostAllowed(s,p,policy){
 const status=automation(s,p);
 if(!status.enabled||policy.access!=='full'||policy.runtimeId!==status.id)
  throw Error(status.issue||'Autonomous access changed. Open Settings → Agent access and send a new request.');
 return status;
}

function file(s,p){
 if(!s.dir||!p||p.id==='lab'||!/^[a-f0-9-]{36}$/i.test(p.id))throw Error('Choose a local project.');
 return join(s.dir,'automation-'+p.id+'.json');
}
function folder(path){
 if(!path||!isAbsolute(path))throw Error('Choose a local project folder.');
 const root=realpathSync(path);
 if(!statSync(root).isDirectory()||root===parse(root).root||root.startsWith('\\\\'))throw Error('Choose a local project folder.');
 return root;
}
// A separate file keeps permission repairs independent of the conversation
// database. The ID pins each run to an owner decision, including after restart.
export function automation(s,p){
 if(!s.dir||!p||p.id==='lab')return {enabled:false};
 let raw;
 try{raw=readFileSync(file(s,p),'utf8')}catch(e){
  return {enabled:false,issue:e.code==='ENOENT'?'':'Cannot read agent access. Check the Studio Board profile folder.'};
 }
 try{
  const {pid,id,path,root}=JSON.parse(raw);
  if(pid!==p.id||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)||p.path&&path!==p.path||folder(path)!==root)throw Error();
  return {enabled:true,id,root};
 }catch{return {enabled:false,issue:'Agent access is invalid or the project folder moved. Review the folder and enable it again.'}}
}
export function configureAutomation(s,p,{enabled,path,expected}){
 const target=file(s,p),current=automation(s,p);
 if(typeof enabled!=='boolean'||expected!==(current.id??null))throw Error('Agent access changed. Reopen Settings.');
 if(!enabled){
  try{unlinkSync(target)}catch(e){if(e.code!=='ENOENT')throw Error('Could not revoke agent access. Check profile folder permissions.')}
  return;
 }
 if(p.path&&p.path!==path)throw Error('The linked project folder changed. Reopen Agent access.');
 const root=folder(path),temp=target+'.'+randomUUID()+'.tmp';
 try{
  writeFileSync(temp,JSON.stringify({pid:p.id,path,root,id:randomUUID()},null,2)+'\n',{flag:'wx',mode:0o600,flush:true});
  renameSync(temp,target);
 }catch(e){try{unlinkSync(temp)}catch{}throw Error('Cannot save agent access. Check the Studio Board profile folder.',{cause:e})}
}
export function autonomousPolicy(s,p,policy,runtimeId){
 const next={...policy,access:'full',runtimeId,autonomy:'auto',writes:false,delivery:null,askAccess:'read'};
 hostAllowed(s,p,next);
 return next;
}
export function autonomous(j){
 const p=JSON.parse(j?.policy||'{}');
 return p.access==='full'&&!!p.runtimeId;
}
export const goalStatus=j=>autonomous(j)?'completed':'approval';
