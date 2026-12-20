import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {z} from 'zod';
import {guesthouse,actions,validatePair} from './guesthouse.mjs';

export function initGuests(db){
 db.exec("CREATE TABLE IF NOT EXISTS guest_runs (id TEXT PRIMARY KEY,pid TEXT,job TEXT,grantId TEXT,slot TEXT,guest TEXT,action TEXT,status TEXT,created INTEGER,detail TEXT,frames INTEGER DEFAULT 0); CREATE INDEX IF NOT EXISTS guest_pending ON guest_runs(status,slot);");
}
export function pair(s){
 const row=s.one("SELECT value FROM settings WHERE name='guesthouse'");
 return row?JSON.parse(row.value):null;
}
function agentAllowed(s,j,p){
 if(!j||!p?.agents||j.pid!==p.pid||j.status!=='running'||j.archived)return false;
 const policy=JSON.parse(j.policy||'{}');
 return policy.access!=='chat'&&(policy.access||j.phase!=='ask'||policy.askAccess!=='chat')&&
  ['ask','custom','worker','director','collect','wrap','route'].includes(j.phase);
}
export function agentGuests(s,j){return !!agentAllowed(s,j,pair(s))}
function authorize(s,pid,job,grantId){
 const p=pair(s);
 if(!p||p.pid!==pid||p.id!==grantId||s.project(pid)?.path!==p.path||
   job&&!agentAllowed(s,s.job(job),p))throw Error('Guesthouse access has changed or the assignment stopped.');
 return p;
}
function enqueue(s,pid,slot,action,job,grantId){
 return s.tx(()=>{
  const p=authorize(s,pid,job,grantId);
  if(!['A','B'].includes(slot)||!actions.includes(action))throw Error('Invalid guest action.');
  if(s.one("SELECT id FROM guest_runs WHERE slot=? AND status IN ('queued','running')",slot))throw Error('Guest '+slot+' is busy. Wait for the current action.');
  const id=randomUUID();
  s.q("INSERT INTO guest_runs(id,pid,job,grantId,slot,guest,action,status,created,detail) VALUES(?,?,?,?,?,?,?,'queued',?,'Queued')",
   id,pid,job,p.id,slot,p[slot],action,Date.now());
  return id;
 });
}

const folder=(root,id)=>join(root,'GuesthouseEvidence',id);
export function registerGuestTool(server,s,j,root){
 const binding=pair(s);
 if(!agentAllowed(s,j,binding))return;
 server.registerTool('publicorder_vm',{
  description:'Control one owner-designated Guesthouse Windows VM. capture returns a guest screenshot. launch requests FiveM Enhanced, optionally joining the configured server. Verify actual spawn later using capture. smoke checks for two different guest frame numbers. interact taps E, directions tap WASD, jump taps Space and cancel taps Escape. Inspect before input. Never interact with credentials or elevation prompts. Evidence is local and images are returned to this chat.',
  inputSchema:{slot:z.enum(['A','B']),action:z.enum(actions)}
 },async({slot,action})=>{
  try{
   const id=enqueue(s,j.pid,slot,action,j.id,binding.id);
   for(let i=0;i<240;i++){
    await pause(200);
    const row=s.one('SELECT * FROM guest_runs WHERE id=?',id);
    if(!row||row.status==='blocked')throw Error(row?.detail||'Guest action stopped.');
    if(row.status!=='recorded')continue;
    authorize(s,j.pid,j.id,binding.id);
    const content=[{type:'text',text:JSON.stringify({slot,action,evidence:id,result:row.detail})}];
    for(let n=1;n<=row.frames;n++)content.push({type:'image',mimeType:'image/jpeg',data:readFileSync(join(folder(root,id),n+'.jpg')).toString('base64')});
    return {content};
   }
   s.q("UPDATE guest_runs SET status='blocked',detail='No Studio host response' WHERE id=? AND status IN ('queued','running')",id);
   throw Error('Studio host timed out. Check the guest before repeating.');
  }catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}
 });
}

// Only the main Windows engine runs this worker. MCP subprocesses enqueue
// fixed actions in SQLite and cannot supply a pipe, host command, or save path.
export function guestWorker(s,root,isRunning,client=guesthouse()){
 let closing=false;
 const busy=new Set();
 s.q("UPDATE guest_runs SET status='blocked',detail='Studio restarted. Inspect guest before repeating.' WHERE status IN ('queued','running')");
 async function bind(m){
  if(!s.project(m.pid)?.path)throw Error('Select the linked PublicOrder project.');
  const previous=pair(s);
  if(previous&&previous.pid!==m.pid)throw Error('Disconnect the current Guesthouse pair first.');
  if(m.remove){
   s.q("DELETE FROM settings WHERE name='guesthouse'");
   return;
  }
  const chosen=validatePair(m.A,m.B,m.server);
  const guests=await client.list();
  for(const name of [m.A,m.B])if(!guests.some(g=>g.name===name))throw Error('Select both machines from the Guesthouse list.');
  if(closing||pair(s)?.id!==previous?.id)throw Error('Guesthouse settings changed. Reopen setup.');
  s.q("INSERT OR REPLACE INTO settings(name,value) VALUES('guesthouse',?)",
   JSON.stringify({...chosen,agents:m.agents===true,pid:m.pid,path:s.project(m.pid).path,id:randomUUID()}));
 }
 async function run(row){
  const {id,pid,slot,action,job,guest,grantId,created}=row;
  const frames=[];
  const dir=folder(root,id);
  const guard=()=>{
   if(closing||Date.now()-created>45000||job&&!isRunning(job)||s.one('SELECT status FROM guest_runs WHERE id=?',id)?.status!=='running')
    throw Error('Guest request expired or was stopped. Inspect the guest before repeating.');
   const p=authorize(s,pid,job,grantId);
   if(guest!==p[slot])throw Error('VM selection changed.');
   return p;
  };
  let status='blocked',detail='';
  try{
   const p=guard();
   detail=await client.execute(p,slot,action,guard,(label,bytes,meta)=>{
    guard();
    mkdirSync(dir,{recursive:true});
    const file=(frames.length+1)+'.jpg';
    writeFileSync(join(dir,file),bytes,{flag:'wx'});
    frames.push({file,label,...meta});
   });
   guard();
   status='recorded';
  }catch(e){detail=e.message.slice(0,350)}
  finally{
   busy.delete(slot);
   if(!closing){
    if(frames.length)try{
     writeFileSync(join(dir,'run.json'),JSON.stringify({id,pid,job,slot,guest,action,status,detail,created,frames},null,2),{flag:'wx'});
    }catch{status='blocked';detail='Unable to save evidence metadata.'}
    s.q("UPDATE guest_runs SET status=?,detail=?,frames=? WHERE id=? AND status='running'",status,detail,frames.length,id);
   }
  }
 }
 function tick(){
  if(closing)return;
  for(const row of s.all("SELECT * FROM guest_runs WHERE status='queued'")){
   if(busy.has(row.slot))continue;
   if(s.q("UPDATE guest_runs SET status='running',detail='Contacting Guesthouse' WHERE id=? AND status='queued'",row.id).changes){
    busy.add(row.slot);
    void run(row);
   }
  }
 }
 return {
  tick,bind,list:client.list,
  queue(m){enqueue(s,m.pid,m.slot,m.action,null,m.grantId);tick()},
  state(){
   const p=pair(s);
   if(!p)return null;
   return {...p,runs:s.all('SELECT * FROM guest_runs WHERE pid=? ORDER BY rowid DESC LIMIT 12',p.pid)};
  },
  close(){closing=true}
 };
}
