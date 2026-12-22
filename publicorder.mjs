// Optional adapter for the reviewed PublicOrder AgentPair kit. Never resolve
// executables or scripts relative to the project being edited by an agent.
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,realpathSync,copyFileSync,constants,readdirSync} from 'node:fs';
import {execFile,execFileSync,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {findPowerShell} from './vm-tests.mjs';
import {noViewer} from './guesthouse.mjs';
// Shared by the one-click test and packaged acceptance exercise. The host still
// checks every operation. A goal never grants new project or guest permissions.
export const liveBrief=`Use Studio Guesthouse tools only. Assign one multiplayer QA specialist to own both guest leases through release. No repository edits, host input, host screenshots, web access or requests for credentials.
1. Discover assigned guests, start only if offline and authorized, sequentially. Confirm fresh workers, private relay and current server slots. If the private link is down while the game server is live, run_test Relay once under the private-server grant. Poll agent_status and client_status for up to two minutes. Do not relaunch a running worker or server. Run Network. Reuse existing active clients. Preserve minimum graphics and verify each client in its settings when safe.
2. If a worker is absent use launch_client worker. For each guest without a spawn bring PublicOrder Agent to front via the white guest taskbar icon just left of FiveM. Hover and select its preview if needed. Use launch_client primary on the visible Join PublicOrder button even when Enhanced is at its menu. Ignore optional Cfx account linking. Let saved Rockstar sign-in finish. Use account helper once only for an expired enrolled session. Stop affected guest at MFA, CAPTCHA or recovery without asking for login. Allow several minutes for loading and recheck status. Never use GTA Online.
3. Confirm one active spawn and window per guest, check F8 slot output. If the game window is cropped and Debug is missing from the left edge of F8, drag the guest window's dark title bar right about 330 pixels (for example x=470 y=10 toX=800 toY=40) then reobserve. For four clients, on A then B (skip A if its two windows already spawned) use F8, Debug, hover Launch Additional Client, confirm highlight with get_view and use launch_client additional once with highlightedView set to the post-hover evidence ID. Never repeat a launch just because it is slow. Verify two windows on each guest and four simultaneous distinct server spawns. Do not change graphics.
4. Test movement even if extra clients are blocked. Establish clear line of sight between two civilians, leave the observer stationary and exit idle camera with a short safe tap. Obtain fresh gameplay views. Use run_test Views with fresh evidence IDs in A,B order, then walk only after WALK_FORWARD on a clear route. If a short walk was too small to see, check both views, repeat on a clear route with steps=12 and an updated observer baseline. Capture the observer immediately afterward and run Compare on its two frames. Verify against fixed landmarks and current server counts. Respect HOLD. Report live evidence IDs, counts, slot mapping, movement, observer judgment, missing graphics evidence and blockers separately. Always release both controls. Stop at M02 review.`;
const hashes={
 'Start-AgentServer.ps1':'F9341763206AD95477934DA3D9620AD3A30B8D2125484D6719B74A0A4BE217EE',
 'Launch-PublicOrder.ps1':'FBAC3DB0493D6BDDEC51A6AB0F727122426B99C64DE1227FC43B3E1AA2D515AF',
 'Check-PublicOrder.ps1':'4B8ADDCD9A11D101676F578A31C0CDE5FE4D25EE41BE137768AE492B7EB2F050',
 'Start-PublicOrder.ps1':'DED7F2DA2EA75D8FDB241EA2B826890C37364E56645C36768A3FC8BC3472D585',
 'Check-AgentServer.ps1':'4CF02F45D58EF39BB6DFA61BA4B68EB98118F1496074B73415B748D23297D173',
 'Invoke-GuestPair.ps1':'5F0F8DAC256CADC85DA05CBDE685AB3B31400CE4FE29F5804C5E4160408F0F37',
 'Account sign-in.exe':'31910A103E5A7DBB2A67A9FA6FD052A2036FDD82241CD3E52996CFE6C2943F2C',
 'PublicOrder Agent.exe':'A4E943AC7A300CDEA214DB41160541ADDF7447FBEF123FCA9B2DC0B9780A9F8F'
};
const root=()=>join(process.env.LOCALAPPDATA,'PublicOrder','AgentPair');
export const names=['FiveM-Tiny11-01','FiveM-Tiny11-02'];
const box=n=>join(root(),'vm0'+n);
function read(path,limit=32768){
 try{
  const f=lstatSync(path);
  if(f.isFile()&&!f.isSymbolicLink()&&f.size<=limit)return readFileSync(path);
 }catch{}
 throw Error('Local kit file missing or invalid. Check the installed worker kit.');
}
function verify(dir,name){
 const hash=createHash('sha256').update(read(join(dir,name),8388608)).digest('hex').toUpperCase();
 if(hash!==hashes[name])throw Error('Unrecognized PublicOrder component. Review the kit before use.');
}
export function checkLauncher(slot,action){
 verify(join(box(slot==='A'?1:2),'inbox'),action==='account'?'Account sign-in.exe':'PublicOrder Agent.exe');
}
function receipt(path){
 try{return JSON.parse(read(path))}catch{throw Error('Missing or invalid worker receipt.')}
}
export function validateWorkers(rows,now=Date.now()){
 if(rows.length!==2||rows[0].status.machine===rows[1].status.machine||rows[0].status.version!==rows[1].status.version)
  throw Error('Workers must have distinct machines and matching versions.');
 return rows.map(({status:s,setup},i)=>{
  if(!s.machine||!s.version||!s.workerPid||!s.relayPid||setup.status!=='Installed'||setup.localDrive!=='C:\\'||
    s.vm!==names[i]||setup.vm!==s.vm||s.machine!==setup.machine||s.version!==setup.version||
    !(Math.abs(now-Date.parse(s.at))<=45000))throw Error('Stale or mismatched worker '+(i+1)+'. Check setup and worker status.');
  return {slot:i?'B':'A',at:new Date(s.at).toISOString(),signedIn:s.auth==='Signed in',resource:s.live==='publicorder_core live'};
 });
}
function workerStatus(){
 const rows=[1,2].map(n=>{
  const dir=join(box(n),'reports');
  return {setup:receipt(join(dir,'setup.json')),status:receipt(join(dir,'status.json'))};
 });
 return validateWorkers(rows);
}
function workers(){
 const state=workerStatus();
 if(!state.every(s=>s.signedIn))throw Error('Worker sign-in unavailable. Check the affected guest.');
 if(!state.every(s=>s.resource))throw Error('Workers signed in. Private relay unavailable. Check client_status before running Relay.');
 return state;
}
function kit(){
 const path=read(join(root(),'kit-path.txt'),2048).toString().trim();
 if(!/^[a-z]:\\/i.test(path))throw Error('Expected the local PublicOrder kit.');
 verify(path,'Check-AgentServer.ps1');
 verify(path,'Invoke-GuestPair.ps1');
 return path;
}
export function powershell(env=process.env){
 try{return findPowerShell(env)}catch{}
 // The desktop may have started before the Codex runtime was added to PATH.
 if(env.SystemRoot&&env.ProgramFiles)try{
  const path=execFileSync(join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
   ['-NoProfile','-NonInteractive','-Command',"(Get-AppxPackage 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation"],
   {windowsHide:true,encoding:'utf8',timeout:5000}).trim();
  if(path.toLowerCase().startsWith(join(env.ProgramFiles,'WindowsApps','OpenAI.CodexPrimaryRuntime.').toLowerCase())&&path.endsWith('__3k8sg7r9htsxt'))
   return realpathSync(join(path,'dependencies/native/powershell/pwsh.exe'));
 }catch{}
 const base=join(env.ProgramFiles||'','WindowsApps');
 try{
  for(const name of readdirSync(base).filter(n=>/^OpenAI\.CodexPrimaryRuntime\.[\w.-]+_x64__3k8sg7r9htsxt$/i.test(n)).sort().reverse()){
   try{return realpathSync(join(base,name,'dependencies/native/powershell/pwsh.exe'))}catch{}
  }
 }catch{}
 throw Error('PowerShell 7.5+ required for PublicOrder. Guesthouse discovery is independent.');
}
async function run(code,args,signal,timeout){
 const exe=powershell();
 try{
  const {stdout}=await promisify(execFile)(exe,['-NoProfile','-NonInteractive','-Command',
   "$ErrorActionPreference='Stop'; if ($PSVersionTable.PSVersion -lt [version]'7.5'){exit 75}; "+code],
   {env:{...process.env,STUDIO_PAIR:JSON.stringify(args)},windowsHide:true,signal,timeout,cwd:kit(),maxBuffer:65536});
  return JSON.parse(stdout.trim());
 }catch(e){
  if(e.code===75)throw Error('PublicOrder requires PowerShell 7.5 or newer.');
  throw Error('Kit unavailable or timed out. Check worker, server and relay status before retrying. Outstanding jobs may finish.');
 }
}
async function serverStatus(signal){
 const r=await run('& .\\Check-AgentServer.ps1 | Select-Object PublicOrderLoaded,PrivateLinkListening,BothVMChecksRecent,DevModeConfigured,Connected,CurrentM02Log,CurrentSpawnSlots,DistinctReportedSpawnSlots,FourLiveSpawnReports | ConvertTo-Json -Compress',{},signal,18000);
 return r;
}
async function relay(guard,signal){
 const state=await serverStatus(signal);
 guard();
 if(!state.PublicOrderLoaded||!state.CurrentM02Log)throw Error('Start the local PublicOrder server before reconnecting the guests.');
 if(state.PrivateLinkListening)return {listening:true,started:false,recent:state.BothVMChecksRecent};
 const directory=kit();
 verify(directory,'Start-AgentServer.ps1');
 for(const name of ['Launch-PublicOrder.ps1','Check-PublicOrder.ps1','Start-PublicOrder.ps1'])
  verify(join(process.env.LOCALAPPDATA,'PublicOrder'),name);
 guard();
 // The pinned helper checks both assigned guests, adapter, rules, executable
 // hash and port ownership. It reuses an existing server and link.
 // Keep long-lived relay handles separate from the launcher's pipes.
 await new Promise((resolve,reject)=>{
  const child=spawn(powershell(),['-NoProfile','-NonInteractive','-File',join(directory,'Start-AgentServer.ps1')],{
   windowsHide:true,stdio:'ignore',cwd:directory,signal,timeout:55000
  });
  child.once('error',reject);
  child.once('exit',code=>code===0?resolve():reject(Error('Private relay did not start. Check existing guest endpoints, port ownership and configured firewall scope.')));
 });
 guard();
 const result=await serverStatus(signal);
 if(!result.PrivateLinkListening)throw Error('Private link not listening. Check the local relay before retrying.');
 return {listening:true,started:true,recent:result.BothVMChecksRecent};
}
async function server(signal){
 const r=await serverStatus(signal);
 if(!r.PublicOrderLoaded||!r.CurrentM02Log)throw Error('The private game server or current game log is unavailable.');
 if(!r.PrivateLinkListening)throw Error('Private link offline. Use run_test Relay once for these assigned guests.');
 if(!r.BothVMChecksRecent)throw Error('Waiting for the next guest relay checks. Recheck within two minutes.');
 return r;
}
export function summarize(receipts,test,observer){
 const roles=test==='Network'?['network','network']:test==='Views'?(observer===1?['observer','mover']:['mover','observer']):['compare'];
 if(!Array.isArray(receipts)||roles.length!==receipts.length)throw Error('Missing worker result.');
 return receipts.map((r,i)=>{
  const slot=test==='Compare'?observer:i+1;
  if(r.vm!==names[slot-1]||r.role!==roles[i]||r.exitCode!==0||r.live!=='publicorder_core live'||!r.answer?.trim())
   throw Error('Guest worker failed or returned mismatched results.');
  // Never forward free-form worker output, local paths or errors to an agent.
  const judgment=r.role==='network'?'reachable':r.role==='mover'?(/^WALK_FORWARD\b/i.test(r.answer)?'walk':'hold'):
   /inconclusive|cannot|not visible|unclear|no (?:clear|visible)|unable/i.test(r.answer)?'inconclusive':
   r.role==='observer'?'review landmarks':r.answer.match(/\b(left|right|closer|farther|away|forward|backward)\b/i)?.[0].toLowerCase()||'inconclusive';
  return {slot:slot===1?'A':'B',role:r.role,judgment,relatedProcesses:Number.isInteger(r.fiveMProcesses)?r.fiveMProcesses:null};
 });
}
export const publicOrder={
 workers,workerStatus,server,serverStatus,relay,checkLauncher,
 async dispatch(test,observer,files,guard,signal,timeout){
  const dir=kit();
  workers();noViewer();guard();
  const args={Test:test,Observer:observer,Timeout:Math.max(10,timeout-20)};
  for(const [key,{file,slot}] of Object.entries(files)){
   const name='vm0'+(slot==='A'?1:2)+'-studio-'+Date.now()+'-'+Object.keys(args).length+'.jpg';
   copyFileSync(file,join(dir,'evidence',name),constants.COPYFILE_EXCL);
   args[key]=name;
  }
  guard();
  const result=await run('$params=$env:STUDIO_PAIR|ConvertFrom-Json -AsHashtable; $rows=@(& .\\Invoke-GuestPair.ps1 @params 6>$null); ConvertTo-Json -InputObject $rows -Compress',args,signal,timeout*1000);
  guard();
  return summarize(result,test,observer);
 }
};
