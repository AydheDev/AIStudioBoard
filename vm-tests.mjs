import {existsSync,realpathSync,readdirSync,readFileSync,statSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {createHash} from 'node:crypto';

// Desktop sessions may retain the PATH from before PowerShell was installed.
export function findPowerShell(env=process.env){
 const roots=[env.ProgramW6432,env.ProgramFiles,env.LOCALAPPDATA&&join(env.LOCALAPPDATA,'Programs')];
 const dirs=[];
 for(const root of new Set(roots.filter(x=>x&&isAbsolute(x)))){
  const home=join(root,'PowerShell');
  try{
   const versions=readdirSync(home).filter(v=>/^7(?:\.\d+)*$/.test(v)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
   dirs.push(...versions.map(v=>join(home,v)));
  }catch{/* Optional installation root. */}
 }
 dirs.push(...(env.PATH||'').split(';').filter(isAbsolute));
 const exe=dirs.map(dir=>join(dir,'pwsh.exe')).find(existsSync);
 if(!exe)throw Error('PowerShell 7 was not found. Install PowerShell 7 or put pwsh.exe on PATH.');
 return realpathSync(exe);
}

export function vmArguments(raw,multiple=false){
 let list;
 try{list=JSON.parse(raw)}catch{}
 if(Array.isArray(list)&&(!multiple||!Array.isArray(list[0])))list=[list];
 if(!Array.isArray(list)||!list.length||list.length>8||list.some(row=>!Array.isArray(row)||row.some(x=>typeof x!=='string'||/[\r\n\0]/.test(x))))
  throw Error('Enter VM arguments as a JSON list of strings. Worker checks can use a list per guest.');
 return list;
}

export function vmBinding(cfg){
 return cfg.vmAuto?JSON.stringify([cfg.vmScript,cfg.vmCheck,cfg.vmRun]):'';
}

export function validateVM(cfg){
 if(!cfg.vmScript&&!cfg.vmCheck&&!cfg.vmRun&&!cfg.vmSimulate&&!cfg.vmAuto)return;
 if(!/^[a-z]:[\\/][^:\r\n\0"]+\.ps1$/i.test(cfg.vmScript||''))throw Error('Select a trusted local PowerShell .ps1 file by absolute path.');
 if(!cfg.vmCheck)throw Error('Provide worker check arguments. Use [] for no arguments.');
 const args=vmArguments(cfg.vmCheck,true);
 if(cfg.vmAuto&&(!cfg.test||!cfg.vmRun))throw Error('Automatic VM testing requires a regular test command and VM test arguments.');
 for(const value of [cfg.vmSimulate,cfg.vmRun].filter(Boolean))args.push(vmArguments(value)[0]);
 if(new Set(args.map(x=>JSON.stringify(x))).size!==args.length)throw Error('Use distinct arguments for each worker check, simulation and live test.');
}

export function vmPlan(cfg,mode){
 validateVM(cfg);
 if(!cfg.vmScript||!['workers','simulate','dispatch'].includes(mode))throw Error('Configure a VM runner for this project first.');
 const app=findPowerShell();
 let script;
 try{
  script=realpathSync(cfg.vmScript);
  if(!/^[a-z]:[\\/].+\.ps1$/i.test(script)||!statSync(script).isFile())throw Error();
 }catch{throw Error('VM runner unavailable. Check the local script path and access permissions.')}
 const digest=createHash('sha256').update(readFileSync(script)).digest('hex');
 const stages=[];
 function add(label,args){
  stages.push({label,argv:[app,'-NoLogo','-NoProfile','-NonInteractive','-File',script,...args]});
 }
 const checks=vmArguments(cfg.vmCheck,true);
 checks.forEach((args,i)=>add('Worker check '+(i+1)+'/'+checks.length,args));
 if(mode!=='workers'){
  const simulation=mode==='simulate',raw=simulation?cfg.vmSimulate:cfg.vmRun;
  if(!raw)throw Error('Configure the requested VM action first.');
  add(simulation?'VM simulation':'VM dispatch',vmArguments(raw)[0]);
 }
 return {mode,digest,stages};
}
