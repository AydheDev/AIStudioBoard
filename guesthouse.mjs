// Windows Guesthouse service protocol 2 and its per-VM headless display.
// No host display, window handles, clipboard, network transport or shell.
import {createConnection,isIPv4} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';

export const servicePipe='\\\\.\\pipe\\guesthouse';
const displayPipe=/^\\\\\.\\pipe\\guesthouse-mcp-[0-9a-f]{16}$/i;
export const actions=['capture','launch','smoke','interact','forward','back','left','right','jump','cancel'];
const keys={interact:'e',forward:'w',back:'s',left:'a',right:'d',jump:'space',cancel:'escape'};

export function validatePair(a,b,server){
 if(![a,b].every(s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=128&&!/[\x00-\x1f\\/]/.test(s))||
   a.toLowerCase()===b.toLowerCase())throw Error('Select two distinct Guesthouse Windows VMs.');
 if(typeof server!=='string')throw Error('Check the server address.');
 if(server){
  const [ip,port,...rest]=server.split(':');
  if(!isIPv4(ip)||!(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))||rest.length||
     !/^[1-9]\d{0,4}$/.test(port)||Number(port)>65535)throw Error('Use a private LAN IPv4 address and port reachable from both guests, or leave it blank.');
 }
 return {A:a,B:b,server};
}

function connect(path){
 return new Promise((resolve,reject)=>{
  const socket=createConnection(path);
  const timer=setTimeout(()=>socket.destroy(Error('Guesthouse pipe connection timed out.')),2500);
  socket.once('error',e=>{clearTimeout(timer);reject(e)});
  socket.once('connect',()=>{clearTimeout(timer);resolve(socket)});
 });
}
async function openPipe(path){
 if(path!==servicePipe&&!displayPipe.test(path))throw Error('Invalid Guesthouse display pipe.');
 for(let i=0;;i++){
  try{return await connect(path)}
  catch(e){
   if(['EACCES','EPERM'].includes(e.code))throw Error('Guesthouse access denied. Check the VM owner, signed-in Windows session and Allow MCP control.');
   if(!['ENOENT','EBUSY','ECONNREFUSED'].includes(e.code)||i>=(path===servicePipe?2:40))
    throw Error(path===servicePipe?'Guesthouse service unavailable. Check the Windows installation.':'Guesthouse display helper unavailable. Check the guest screen and permissions.');
   await sleep(125);
  }
 }
}
function line(socket,body){
 return new Promise((resolve,reject)=>{
  const parts=[];let size=0;
  const timer=setTimeout(()=>finish(Error('Guesthouse response timed out.')),8500);
  function finish(error,value){
   clearTimeout(timer);socket.off('data',read);socket.off('close',closed);socket.off('error',closed);
   if(error)reject(error);else resolve(value);
  }
  function closed(){finish(Error('Guesthouse disconnected. Check the guest before retrying.'))}
  function read(chunk){
   size+=chunk.length;
   if(size>5*1024*1024)return finish(Error('Guesthouse returned too much data.'));
   parts.push(chunk);
   if(!chunk.includes(10))return;
   try{finish(null,JSON.parse(Buffer.concat(parts).toString('utf8')))}
   catch{finish(Error('Invalid Guesthouse response.'))}
  }
  if(socket.destroyed)return closed();
  socket.on('data',read).once('close',closed).once('error',closed);
  socket.write(JSON.stringify(body)+'\n');
 });
}

export function guesthouse(dial=openPipe,delay=sleep){
 async function ask(ask,name){
  const socket=await dial(servicePipe);
  try{
   const r=await line(socket,{protocol:2,ask,name});
   if(r?.answer==='refused')throw Error('Guesthouse refused: '+String(r.reason).slice(0,260));
   if(r?.answer!==ask)throw Error('Unexpected Guesthouse service reply.');
   return r;
  }finally{socket.destroy()}
 }
 async function list(){
  const r=await ask('status');
  if(r.protocol!==2||!Array.isArray(r.machines))throw Error('This build requires Guesthouse Windows service protocol 2.');
  return r.machines.filter(m=>m.system==='windows'&&!m.needs_owner&&typeof m.name==='string')
   .map(m=>({name:m.name,running:m.state==='running'&&m.set_up===true,allowed:m.allow_mcp===true}));
 }
 async function execute(pair,slot,action,guard,record){
  if(!['A','B'].includes(slot)||!actions.includes(action))throw Error('Invalid guest request.');
  validatePair(pair.A,pair.B,pair.server);
  const name=pair[slot];
  const matches=(await list()).filter(m=>m.name.toLowerCase()===name.toLowerCase());
  if(matches.length!==1||matches[0].name!==name)throw Error('Designated VM missing or renamed. Check the pair in Tests.');
  if(!matches[0].allowed)throw Error('Enable Allow MCP control for '+name+' in Guesthouse.');
  if(!matches[0].running)throw Error('Start '+name+' in Guesthouse and sign in to the guest.');
  guard();
  const {pipe}=await ask('mcp_screen',name);
  if(typeof pipe!=='string'||!displayPipe.test(pipe))throw Error('Invalid Guesthouse display pipe.');
  const socket=await dial(pipe);
  let id=0;
  async function rpc(op,params={}){
   guard();
   const reply=await line(socket,{id:++id,op,...params});
   if(reply?.id!==id||reply.ok!==true)throw Error('Guesthouse '+op+' failed. '+String(reply?.message||'Invalid response.').slice(0,200));
   return reply;
  }
  async function capture(label){
   const r=await rpc('screenshot',{format:'jpeg',quality:82,max_width:1280});
   const bytes=typeof r.data==='string'?Buffer.from(r.data,'base64'):null;
   if(!bytes||bytes.length<4||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9||
      !Number.isInteger(r.width)||!Number.isInteger(r.height)||r.width<1||r.height<1)throw Error('Invalid guest frame.');
   guard();
   record(label,bytes,{width:r.width,height:r.height,frame:r.frame_number??null,at:Date.now()});
   return r.frame_number;
  }
  try{
   let ready=false;
   for(let i=0;i<32;i++){
    const state=await rpc('status');
    if(state.linux!==false)throw Error('A Windows guest is required.');
    if(state.connected&&state.has_helper&&state.width>0&&state.height>0){ready=true;break}
    await delay(250);
   }
   if(!ready)throw Error('Guest screen helper is not ready. Check the Windows guest and its display driver.');
   const before=await capture(action==='capture'?'capture':'before');
   if(action==='capture')return 'Guest frame captured';
   if(action!=='smoke'){
    // The Run dialog, path and keys are fixed. No model-supplied text is typed.
    const exe='"%LOCALAPPDATA%\\FiveM for GTAV Enhanced\\FiveM.exe"';
    const program=exe+(pair.server?' cfx://connect/'+pair.server:'');
    const actions=action==='launch'?[
     {type:'hotkey',keys:['win','r']},{type:'wait_ms',ms:700},{type:'hotkey',keys:['ctrl','a']},
     ...Array.from(program).flatMap(text=>[{type:'text',text},{type:'wait_ms',ms:12}]),{type:'key',key:'enter'}
    ]:[{type:'key',key:keys[action]}];
    if((await rpc('input',{actions})).dispatched!==actions.length)throw Error('Partial guest input. Inspect the guest before retrying.');
   }
   await delay(action==='launch'?4000:1200);
   const after=await capture('after');
   if(action==='smoke'){
    if(!Number.isInteger(before)||!Number.isInteger(after)||before===after)throw Error('No fresh guest frame observed. Inspect the evidence.');
    return 'Display smoke check passed · two distinct frames';
   }
   return action==='launch'?'FiveM launch requested · verify in guest':'Guest input sent · inspect the result';
  }finally{socket.destroy()}
 }
 return {list,execute};
}
