// This module runs only in the desktop engine. The installed Guesthouse client
// owns the Windows pipe handshake and per-machine authorization.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {inspect,classify} from './guest-screen.mjs';

export const slots=['A','B'];
export const keys={interact:'e',forward:'w',back:'s',left:'a',right:'d',jump:'space',sprint:'shift',crouch:'ctrl',reload:'r',map:'m',inventory:'i',pause:'p',tab:'tab',one:'1',two:'2',three:'3',four:'4',left_arrow:'left',right_arrow:'right',up_arrow:'up',down_arrow:'down',cancel:'escape',console:'f8',enter:'enter'};
export const gestures=[...Object.keys(keys),'switch','hover','click','right_click','double_click','drag','walk','connect'];
export const launches=['worker','primary','additional','account','pinned'];
export const actions=['capture','smoke','start','stop',...gestures,...launches];
export function validatePair(a,b){
 if(![a,b].every(s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=128&&!/[\x00-\x1f\\/]/.test(s))||
   a.toLowerCase()===b.toLowerCase())throw Error('Select two distinct Guesthouse Windows VMs.');
 return {A:a,B:b};
}

async function transport(work){
 const client=new Client({name:'studio-board',version:'1'});
 try{
  await client.connect(new StdioClientTransport({
   command:join(process.env.ProgramFiles,'Guesthouse/ruxn-mcp.exe'),stderr:'ignore'
  }),{timeout:6000});
  return await work(async(name,args={})=>{
   const reply=await client.callTool({name,arguments:args},undefined,{timeout:16000});
   if(reply.isError)throw Error();
   return reply.content;
  });
 }catch(e){
  if(e instanceof GuestError)throw e;
  throw Error('Guesthouse control unavailable. Check the local service, MCP permission and guest display. Reobserve before retrying.');
 }finally{await client.close().catch(()=>{})}
}
class GuestError extends Error{}
function assert(ok,msg){if(!ok)throw new GuestError(msg)}
export function noViewer(){
 let tasks;
 try{
  tasks=execFileSync(join(process.env.SystemRoot,'System32/tasklist.exe'),['/FI','IMAGENAME eq guesthouse-viewer.exe','/FO','CSV','/NH'],
   {windowsHide:true,encoding:'utf8',timeout:3000});
 }catch{throw new GuestError('Unable to check guest takeover. Control paused.')}
 // ruxn-mcp itself starts a headless guesthouse-viewer helper for screenshots.
 // Match the kit's visible-window check so its own helper is never a takeover.
 if(!/guesthouse-viewer\.exe/i.test(tasks))return;
 let visible;
 try{
  visible=execFileSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
   ['-NoProfile','-NonInteractive','-Command',"[Console]::Write(@(Get-Process -Name guesthouse-viewer -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0).Count)"],
   {windowsHide:true,encoding:'utf8',timeout:4000});
 }catch{throw new GuestError('Unable to check guest takeover. Control paused.')}
 assert(visible.trim()==='0','Guest viewer open. Control reserved for the user.');
}
async function targets(call){
 const rows=JSON.parse((await call('list_targets')).find(x=>x.type==='text').text).targets;
 return rows.filter(t=>t.kind==='windows'&&t.os==='windows'&&typeof t.name==='string'&&t.id===t.name)
  .map(t=>({name:t.name,running:t.state==='running',allowed:t.capabilities?.includes('observe')===true,
   input:t.capabilities?.includes('input')===true,power:t.capabilities?.includes('lifecycle')===true}));
}
function point(frame,options,type='click'){
 const {x,y}=options;
 assert(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<frame.width&&y<frame.height,'Use pixels inside the most recent guest view.');
 return {type,x,y};
}
function clickLabel(frame,pattern){
 const matches=frame.lines.filter(l=>pattern.test(l.text));
 assert(matches.length===1,'Expected control is not uniquely visible. Bring the approved window forward and reobserve.');
 return point(frame,matches[0]);
}
function command(action,frame,options){
 if(Object.hasOwn(keys,action))return [{type:'key',key:keys[action]}];
 switch(action){
  case 'switch':return [{type:'hotkey',keys:['alt','tab']}];
  case 'right_click':return [{...point(frame,options),button:'right'}];
  case 'hover':case 'click':case 'double_click':return [point(frame,options,action==='hover'?'move':action)];
  case 'drag':{
   const from=point(frame,options),to=point(frame,{x:options.toX,y:options.toY});
   return [{type:'drag',from_x:from.x,from_y:from.y,to_x:to.x,to_y:to.y,steps:20}];
  }
  case 'walk':return Array.from({length:options.steps??3},()=>[{type:'key',key:'w'},{type:'wait_ms',ms:85}]).flat();
  case 'connect':return [{type:'text',text:'connect 127.0.0.1:30121'}];
  case 'pinned':
   assert(Number.isInteger(options.pin)&&options.pin>=1&&options.pin<=9,'Missing approved taskbar application.');
   return [{type:'hotkey',keys:['win',String(options.pin)]}];
  case 'primary':return [clickLabel(frame,/join\s*public\s*order/i)];
  case 'additional':
   // Only accept the previously hovered point when the specialist has confirmed
   // the highlighted menu in a second observation at the same resolution.
   if(options.confirmedHover)return [point(frame,options.confirmedHover)];
   return [clickLabel(frame,/launch\s+additional\s+client/i)];
  case 'worker': case 'account':{
   const program=action==='worker'?'PublicOrder Agent':'Account sign-in';
   return [{type:'hotkey',keys:['win','r']},{type:'wait_ms',ms:650},{type:'hotkey',keys:['ctrl','a']},
    {type:'text',text:'"S:\\'+program+'.exe"'},{type:'key',key:'enter'}];
  }
  default:throw new GuestError('Invalid guest input.');
 }
}
export function guesthouse(withClient=transport,checkViewer=noViewer,scan=inspect){
 const list=()=>withClient(targets);
 async function execute(pair,slot,action,guard,record,options={},signal){
  assert(slots.includes(slot)&&actions.includes(action),'Invalid guest request.');
  validatePair(pair.A,pair.B);
  return withClient(async call=>{
   const name=pair[slot],matches=(await targets(call)).filter(m=>m.name===name);
   assert(matches.length===1,'Assigned VM unavailable. Check the name and Allow MCP control.');
   const vm=matches[0],target_id=vm.name;
   function ready(){guard();checkViewer();guard()}
   ready();
   if(['start','stop'].includes(action)){
    assert(vm.power,'Guest power control unavailable.');
    if(vm.running===(action==='start'))return 'Already in requested state';
    await call('power_target',{target_id,action});
    return 'Power request sent. Recheck status before continuing.';
   }
   assert(vm.running&&vm.allowed,'Guest unavailable for observation.');
   async function capture(label){
    ready();
    const image=(await call('screenshot',{target_id,format:'jpeg',max_width:launches.includes(action)&&!options.confirmedHover?1920:1280,quality:96})).find(i=>i.type==='image');
    assert(image?.data?.length<7_000_000,'Guest image unavailable.');
    const bytes=Buffer.from(image.data,'base64');
    assert(bytes.length>4&&bytes.readUInt16BE(0)===0xffd8&&bytes.readUInt16BE(bytes.length-2)===0xffd9,'Invalid guest frame.');
    const frame=await scan(image.data,signal);
    ready();
    const privacy=classify(frame);
    if(action==='account'){
     assert(privacy.login&&!privacy.challenge,'No recognized Rockstar login. Stop for private verification.');
    }else{
     assert(!privacy.login,'Rockstar sign-in detected. No image saved. Use the approved account procedure once if enabled. Never request login details.');
     assert(!privacy.sensitive,'Private sign-in or verification detected. Guest input and image delivery stopped.');
     if(label)record(label,bytes,{width:frame.width,height:frame.height,at:Date.now()});
    }
    return frame;
   }
   const view=await capture(action==='capture'?'capture':action==='smoke'?'before':null);
   if(action==='capture')return 'Guest frame captured';
   if(action==='smoke'){
    await sleep(800,undefined,{signal});await capture('after');
    return 'Two guest observations recorded. Gameplay unverified.';
   }
   assert(vm.input,'Guest input unavailable.');
   if(options.confirmedHover)assert(view.width===options.confirmedHover.width&&view.height===options.confirmedHover.height,'Guest display changed. Hover again.');
   const inputs=command(action,view,options);
   ready();
   await call('act',{target_id,actions:inputs,coord_space:'pixels',return_screenshot:false,settle_ms:850});
   return 'Guest request sent. Verify with a fresh observation.';
  });
 }
 return {list,execute};
}
