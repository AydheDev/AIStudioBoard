/* Run this file from the trusted primary checkout with cwd set to a candidate.
   Stage only the desktop sources. Reuse installed dependencies in the parent repo. */
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {join,dirname,basename} from 'node:path';
import {mkdirSync,copyFileSync,mkdtempSync,readdirSync,rmSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base=dirname(fileURLToPath(import.meta.url));
const parent=join(base,'obj');
mkdirSync(parent,{recursive:true});
const root=realpathSync(parent),cwd=mkdtempSync(join(root,'board-verify-'));
function run(exe,args){execFileSync(exe,args,{cwd,stdio:'inherit',windowsHide:true,timeout:180000})}
try{
 for(const sub of ['','Verification']){
  mkdirSync(join(cwd,sub),{recursive:true});
  for(const file of readdirSync(join(process.cwd(),sub),{withFileTypes:true})){
   if(file.isFile()&&/\.(mjs|js|css|html|json|csproj|cs|ico)$/.test(file.name))copyFileSync(join(process.cwd(),sub,file.name),join(cwd,sub,file.name));
  }
 }
 for(const name of ['live.js','studio.js'])run(process.execPath,['--check',name]);
 await build({absWorkingDir:cwd,entryPoints:['engine.mjs'],bundle:true,platform:'node',format:'cjs',target:'node24',outfile:'engine.cjs'});
 await build({absWorkingDir:cwd,entryPoints:['view.mjs'],bundle:true,platform:'browser',format:'iife',globalName:'StudioUI',outfile:'answers.cjs'});
 run(process.execPath,['--test','turn-context.test.mjs','goal-criteria.test.mjs','project-archive.test.mjs','continuity.test.mjs','economy.test.mjs','allocation.test.mjs','delivery.test.mjs','attachments.test.mjs','runtime-access.test.mjs','project-git.test.mjs','guesthouse.test.mjs','tests.mjs','tracking.test.mjs','director.test.mjs','integration.test.mjs','conversations.test.mjs','answers.test.mjs','agent-api.test.mjs','network.test.mjs']);
 run('dotnet',['build','-c','Release','--nologo','-v','quiet']);
 run('dotnet',['run','--project','Verification/Verify.csproj','-c','Release']);
}finally{
 const path=realpathSync(cwd);
 if(dirname(path)===root&&basename(path).startsWith('board-verify-'))rmSync(path,{recursive:true,force:true,maxRetries:3});
}
