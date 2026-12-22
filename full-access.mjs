import {autonomous,hostAllowed} from './runtime-access.mjs';
import {randomUUID} from 'node:crypto';
import {realpathSync,statSync} from 'node:fs';
import {isAbsolute,parse} from 'node:path';
import {revision} from './policy.mjs';

// Only the desktop permission picker can issue a grant. Ordinary task and
// global preference overrides must never authorize direct writes.
const key=pid=>'project-access:'+pid;
export function grantFor(s,p){
 if(!p?.path||p.id==='lab')return null;
 const raw=s.one('SELECT value FROM settings WHERE name=?',key(p.id));
 if(!raw)return null;
 const grant=JSON.parse(raw.value);
 return grant.path===p.path?grant:null;
}
export function changeAccess(s,{pid,folder,enabled}){
 const p=s.project(pid);
 if(!p||pid==='lab'||typeof enabled!=='boolean')throw Error('Choose a project to change its access.');
 if(!enabled){s.q('DELETE FROM settings WHERE name=?',key(pid));return}
 if(!folder||p.path&&folder!==p.path)throw Error('Review the current project folder before enabling Full access.');
 if(!p.path)revision(folder);
 const root=realpathSync(folder);
 if(!isAbsolute(root)||root===parse(root).root||root.startsWith('\\\\')||!statSync(root).isDirectory())throw Error('Select a local project folder.');
 const current=grantFor(s,p);
 if(current?.root===root)return;
 s.tx(()=>{
  if(!p.path)s.q('UPDATE projects SET path=? WHERE id=?',folder,pid);
  s.q('INSERT OR REPLACE INTO settings(name,value) VALUES(?,?)',key(pid),JSON.stringify({path:folder,root,id:randomUUID()}));
 });
}
export function requireGrant(s,p,policy){
 if(policy?.runtimeId)return hostAllowed(s,p,policy);
 const grant=grantFor(s,p);
 if(!grant||grant.root!==realpathSync(p.path)||policy&&policy.grant!==grant.id)
  throw Error('Full access has changed. Select the project and review permissions before starting again.');
 return grant;
}
export const directWriter=j=>autonomous(j)||['ask','custom','worker'].includes(j.phase)&&JSON.parse(j.policy||'{}').access==='full';
