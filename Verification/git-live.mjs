// Exercise a real packaged, sandboxed Director on a throwaway local project.
// An intentionally stale SHA exercises the push grant but cannot reach GitHub.
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {join,resolve} from 'node:path';
import {existsSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const install=resolve(process.argv[2]);
assert.ok(existsSync(join(install,'isolated-test.marker')));
const folder=mkdtempSync(join(tmpdir(),'studio-branch-'));
const git=(...args)=>execFileSync('git',['-C',folder,'-c','core.hooksPath=NUL',...args],{encoding:'utf8',windowsHide:true}).trim();
git('init','-b','main','-q');
git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-q','--allow-empty','-m','Fixture');
git('config','user.name','Test');git('config','user.email','test@example.invalid');
writeFileSync(join(folder,'test.txt'),'QA fixture');
const head=git('rev-parse','HEAD');
const origin='https://github.com/example/studio-verification.git';
git('remote','add','origin',origin);
const app=spawn(join(install,'Studio Board.exe'),['--verify-guest-engine',randomUUID()],{windowsHide:true});
const send=m=>app.stdin.write(JSON.stringify(m)+'\n');
let pid,ready=false,added=false,configured=false,sent=false,job,used=false,pushUsed=false;
const timer=setTimeout(()=>{app.stdin.end();process.exitCode=1},180000);
app.once('exit',()=>{clearTimeout(timer);if(!used||!pushUsed||git('ls-tree','--name-only','HEAD')!=='test.txt'||git('branch','--show-current')!=='qa/project-branch')process.exitCode=1});
createInterface({input:app.stdout}).on('line',line=>{
 const m=JSON.parse(line);
 if(m.type==='problem'||m.type==='projectAccess'&&m.error){
  console.error(m.message||m.error);process.exitCode=1;return app.stdin.end();
 }
 if(m.type==='monitor'&&m.models?.length)ready=true;
 if(m.type==='board'){
  if(!added){added=true;send({type:'add',name:'Git fixture',folder})}
  const p=m.projects.find(p=>p.name==='Git fixture');
  if(p&&!pid){pid=p.id;send({type:'projectAccess',pid,enabled:true,folder})}
  const j=m.jobs.find(j=>j.id===job);
  if(j?.activity==='MCP · git_create_branch')used=true;
  if(m.events.some(e=>e.job===job&&e.kind==='git'&&e.body==='Checking owner-approved Git push'))pushUsed=true;
  if(j&& !['queued','running','waiting'].includes(j.status)){
   console.log((j.result||'').slice(0,390));console.log('Director',j.status,'MCP branch tool observed',used,'push request',pushUsed,'current branch',git('branch','--show-current'));
   if(j.status!=='completed'||!used||!pushUsed)process.exitCode=1;
   app.stdin.end();
  }
 }
 if(m.type==='projectAccess')send({type:'gitPermissions',pid,save:true,folder,branches:true,commits:true,push:true,origin});
 if(m.type==='gitPermissions'&&m.saved)configured=true;
 if(m.type==='accepted'&&m.action==='new')job=m.focus;
 if(ready&&configured&&!sent){
  sent=true;
  send({type:'new',pid,kind:'ask',delivery:'full',brief:'Use studio git_create_branch with checkout true, branch qa/project-branch and expectedHead '+head+'. Then call git_commit_files with branch qa/project-branch, expectedHead '+head+', files [test.txt] and message Add fixture. Then verify the stale-commit guard by calling git_push_branch once with branch qa/project-branch and expectedHead '+ '0'.repeat(40)+'. Expect rejection before network. Never try a valid SHA on push. No shell, content edits or other tools. Report the short result from each tool.'});
 }
});
