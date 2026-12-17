import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {readdir,lstat,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {hash,clean} from './monitor.mjs';

const states=['running','waiting','queued','completed','interrupted','passed','failed','review','cancelled','stale','unknown'];
const actions=['','File edit','Command','Tool call','Web search','Image review','Delegation','Waiting for agents','Asked for input','MCP tool','Progress update','MCP handoff','Checking inbox','Working on brief','Inspecting files','Working','Waiting for input'];
const clients=['Codex Desktop','Codex CLI','IDE','App server','Codex exec','Subagent','Codex','Game design','Shaders','Networking','Gameplay','QA'];
const validId=s=>typeof s==='string'&&/^[a-f0-9]{24}$/.test(s);
const fresh=(at,now)=>Number.isSafeInteger(at)&&at>0&&at<=now+30000;
const ongoing=r=>['running','waiting','queued'].includes(r.status);
export function publicRow(r){
  if(!validId(r.id)||!states.includes(r.status)||!Number.isSafeInteger(r.at))throw Error('Invalid task metadata');
  return {id:r.id,title:clean(r.title)||'Codex task',client:clients.includes(r.client)?r.client:'Codex',
    at:r.at,status:r.status,action:actions.includes(r.action)?r.action:''};
}
export function deviceLink(folder,keyHex,device,name){
  if(!validId(device)||!/^[a-f0-9]{64}$/.test(keyHex)||!folder||!clean(name,36))throw Error('Invalid pairing settings.');
  const key=Buffer.from(keyHex,'hex'),prefix='studio-v3-'+hash(key)+'-', filename=prefix+device+'.sbd',file=join(folder,filename);
  const tracked=new Map();
  function observe(rows,now=Date.now()){
    for(const r of rows)if(ongoing(r))tracked.set(r.id,now);
    for(const [id,at] of tracked)if(now-at>3600000)tracked.delete(id);
  }
  function encode(rows,now=Date.now()){
    observe(rows,now);
    const list=[];
    for(const r of rows){
      if(tracked.has(r.id)&&now-tracked.get(r.id)<=3600000)list.push(publicRow(r));
    }
    list.sort((a,b)=>Number(ongoing(b))-Number(ongoing(a))||b.at-a.at);
    const json=JSON.stringify({device,name:clean(name,36),at:now,rows:list.slice(0,1200)});
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(filename));
    return Buffer.concat([iv,cipher.update(json,'utf8'),cipher.final(),cipher.getAuthTag()]);
  }
  function decode(bytes,basename,now=Date.now()){
    if(bytes.length>1024*1024||bytes.length<29)throw Error('Invalid snapshot.');
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    cipher.setAAD(Buffer.from(basename));cipher.setAuthTag(bytes.subarray(-16));
    const packet=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString('utf8'));
    if(!validId(packet.device)||basename!==prefix+packet.device+'.sbd'||!fresh(packet.at,now)||!Array.isArray(packet.rows)||packet.rows.length>1200)throw Error('Invalid device.');
    const offline=now-packet.at>90000;
    return {id:packet.device,name:clean(packet.name,36)||'Windows PC',at:packet.at,offline,
      rows:packet.rows.map(r=>{
        const row=publicRow(r);
        if(!fresh(row.at,now))throw Error('Invalid timestamp.');
        if(offline)row.status='offline';
        else if(clients.slice(0,7).includes(row.client)&&row.status==='running'&&now-row.at>180000)row.status='stale';
        return row;
      })};
  }
  async function push(rows,now){
    const tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
    await writeFile(tmp,encode(rows,now),{flag:'wx'});
    try{await rename(tmp,file)}catch(e){await unlink(tmp).catch(()=>{});throw e}
  }
  async function pull(now=Date.now()){
    const names=(await readdir(folder)).filter(x=>x!==filename&&x.startsWith(prefix)&&/^[a-f0-9]{24}\.sbd$/.test(x.slice(prefix.length)));
    const peers=[];
    let skipped=names.length>64;
    for(const entry of names.slice(0,64)){
      try{
        const path=join(folder,entry),info=await lstat(path);
        if(!info.isFile()||info.size>1024*1024)throw Error('Invalid snapshot.');
        const peer=decode(await readFile(path),entry,now);
        if(now-peer.at<=7*86400000)peers.push(peer);
      }catch{skipped=true}
    }
    return {peers,skipped};
  }
  return {name:clean(name,36),filename,observe,encode,decode,push,pull,
    async remove(){try{await unlink(file)}catch(e){if(e.code!=='ENOENT')throw e}}};
}
