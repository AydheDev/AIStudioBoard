import {git,revision,validate} from './policy.mjs';
import {authorize} from './integration.mjs';
import {command} from './checks.mjs';

const gitCheck=JSON.stringify(['git','show','--format=','--check','--no-ext-diff','--no-textconv','HEAD']);

// Inspecting a repository never attaches it or changes settings. Save rechecks
// the branch, scope and executable before persisting both changes atomically.
export function accessSetup(s,prefs,m){
 const p=s.project(m.pid);
 if(!p||p.id==='lab')throw Error('Select a project outside QA Playground to enable edits.');
 if(p.path&&m.folder&&m.folder!==p.path)throw Error('The project folder changed. Reopen setup.');
 const path=p.path||m.folder;
 if(!path)throw Error('Choose the repository folder first.');
 const base=revision(path);
 const branch=git(path,['branch','--show-current']);
 if(!branch)throw Error('Check out a branch before setting up edits.');
 const cfg=prefs.read(p.id);
 const existing=cfg.test&&cfg.test!==gitCheck?cfg.test:'';
 const details={path,branch,sparse:cfg.sparse||'@root',existing};
 if(m.save!==true)return details;
 if(m.branch!==branch||m.folder!==path||m.existing!==existing)throw Error('Repository or check settings changed. Reopen setup to review them.');
 const test=m.check==='git'?gitCheck:m.check==='existing'?existing:'';
 if(!test)throw Error('Choose a verification check.');
 const availability=cfg.availability==='reserved'?(test===gitCheck?'available':'request'):cfg.availability;
 const changes=validate({writes:true,target:branch,sparse:m.sparse.trim(),test,availability});
 authorize(path,{...cfg,...changes},'goal',base);
 command(test);
 s.tx(()=>{
  if(!p.path)s.q('UPDATE projects SET path=? WHERE id=?',path,p.id);
  prefs.put(p.id,{...prefs.get(p.id),...changes});
 });
 return {...details,saved:true};
}
