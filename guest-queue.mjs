import {createHmac,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {z} from 'zod';
import {guesthouse,slots,gestures,launches,validatePair} from './guesthouse.mjs';
import {publicOrder,names} from './publicorder.mjs';

export function initGuests(db){
 db.exec("CREATE TABLE IF NOT EXISTS guest_runs (id TEXT PRIMARY KEY,pid TEXT,job TEXT,grantId TEXT,slot TEXT,guest TEXT,action TEXT,status TEXT,created INTEGER,detail TEXT,frames INTEGER DEFAULT 0); CREATE INDEX IF NOT EXISTS guest_pending ON guest_runs(status,slot);"+
 "CREATE TABLE IF NOT EXISTS guest_args (id TEXT PRIMARY KEY, args TEXT, result TEXT);"+
 "CREATE TABLE IF NOT EXISTS guest_leases (guest TEXT PRIMARY KEY COLLATE NOCASE,job TEXT,grantId TEXT,expires INTEGER);");
}
const key=pid=>'guesthouse:'+pid;
function bindings(s){
 return s.all("SELECT value FROM settings WHERE name='guesthouse' OR name LIKE 'guesthouse:%'").map(row=>{
  const p=JSON.parse(row.value);
  // Preserve 0.6.18 pairings without widening a legacy grant.
  return {observe:true,timeout:180,retention:7,limit:2,profile:'observe',...p};
 });
}
export function pair(s,pid){return bindings(s).find(p=>p.pid===pid)}
export function guestRequest(text){
 return /\b(?:guest[ -]?house|vms?|virtual machines?|guest (?:workers?|slots?|leases?|machines?|vms?|clients?|pair)|(?:check|test|assigned|both) guests)\b|\bguesthouse_/i.test(text||'');
}
function agentAllowed(s,j,p){
 if(!j||!p?.agents||p.paused||j.pid!==p.pid||s.project(p.pid)?.path!==p.path||j.status!=='running'||j.archived)return false;
 if(!guestRequest(j.brief)&&!guestRequest(j.title)&&!guestRequest(s.one("SELECT body FROM events WHERE job=? AND kind='guidance' ORDER BY seq DESC LIMIT 1",j.id)?.body))return false;
 const policy=JSON.parse(j.policy||'{}');
 return policy.access!=='chat'&&(policy.access||j.phase!=='ask'||policy.askAccess!=='chat')&&
  ['ask','custom','worker','director','collect','wrap','route'].includes(j.phase);
}
export function agentGuests(s,j){return !!agentAllowed(s,j,pair(s,j?.pid))}
function authorize(s,pid,job,grantId){
 const p=pair(s,pid);
 if(!p||p.paused||p.id!==grantId||s.project(pid)?.path!==p.path||
   job&&!agentAllowed(s,s.job(job),p))throw Error('Guesthouse access has changed or the assignment stopped.');
 return p;
}
const folder=(root,id)=>join(root,'GuesthouseEvidence',id);
const slot=z.enum(slots),point=z.number().int().min(0).max(4095);
const api={
 list_vms:['List only the VMs assigned to this project and the current grants.',{}],
 get_status:['Check current Guesthouse controller status and assigned target availability.',{slot}],
 start_vm:['Request start for this assigned guest. Verify readiness afterwards.',{slot}],
 stop_vm:['Request graceful shutdown only on explicit owner request.',{slot}],
 get_view:['Observe one assigned guest. Returns a local evidence ID and JPEG. Stop at private prompts.',{slot}],
 action:['Send one fixed guest action after inspecting a fresh view. click, double_click and hover use pixels in that view. Drag a guest window by its title bar from x,y to toX,toY if partly offscreen. walk defaults to 3 steps. Check a clear path before extending up to 12. connect enters the fixed relay command in an already-open FiveM F8 console. Verify it before enter.',{slot,action:z.enum(gestures),x:point.optional(),y:point.optional(),toX:point.optional(),toY:point.optional(),steps:z.number().int().min(1).max(12).optional(),view:z.string().uuid()}],
 launch_client:['Guest controls profile: pinned activates the owner-approved taskbar app. PublicOrder profile: start worker if absent, primary via visible Join PublicOrder, additional via highlighted F8 Debug Launch Additional Client (pass highlightedView with the fresh view ID captured AFTER hover to confirm the highlighted menu item), account for verified expired Rockstar session once. Reuse open clients first.',{slot,procedure:z.enum(launches),highlightedView:z.string().uuid().optional()}],
 client_status:['Current server sessions and spawn slots. Inspect guest windows independently using get_view and switch. Never count processes as clients.',{}],
 agent_status:['Check both guest workers. signedIn is the CLI state and resource is the latest private link check. If resource is false, inspect client_status before run_test Relay. Does not establish Rockstar login.',{}],
 run_test:['Dispatch Relay (reconnect the existing private game server to the assigned pair, then poll status for up to two minutes), Network, Views (reviewed active gameplay A then B), or Compare (same observer before and after) to the local pair. Use only fresh evidence IDs. Results are judgments, not proof.',{test:z.enum(['Relay','Network','Views','Compare']),observer:slot.optional(),first:z.string().uuid().optional(),second:z.string().uuid().optional()}],
 test_results:['Read structured evidence for this assignment and grant.',{evidence:z.string().uuid()}],
 release_control:['Release this assignment’s guest lease.',{slot}]
};
function request(op,args){
 const parsed=z.object(api[op][1]).strict().parse(args);
 return {slot:parsed.slot||'A',action:({start_vm:'start',stop_vm:'stop',get_view:'capture',action:parsed.action,launch_client:parsed.procedure})[op]||op};
}
const paired=action=>['run_test','client_status','agent_status','list_vms'].includes(action);
const passive=action=>['get_status','client_status','agent_status','list_vms','release_control'].includes(action);
function permits(p,a){
 if(passive(a)&&!['client_status','agent_status'].includes(a))return;
 if(['start','stop'].includes(a)){if(!p.power)throw Error('VM power control disabled.');return}
 if(!['client_status','agent_status','run_test'].includes(a)&&!p.observe)throw Error('Guest observation disabled.');
 if(['capture','smoke'].includes(a))return;
 if(!['agent_status','client_status'].includes(a)&&!p.automate)throw Error('Guest automation disabled.');
 if(p.profile==='publicorder'&&!p.privateServer&&gestures.includes(a))throw Error('Private test server access disabled.');
 if(a==='pinned'){
  if(p.profile!=='guest'||!p.pin)throw Error('No approved guest taskbar application.');
  return;
 }
 if(['agent_status','client_status','run_test',...launches,'connect'].includes(a)){
  if(p.profile!=='publicorder'||p.A!==names[0]||p.B!==names[1])throw Error('PublicOrder profile required.');
  if(!p.workers)throw Error('Guest worker integration disabled.');
  if(a!=='agent_status'&&!p.privateServer)throw Error('Private test server access disabled.');
  if(a==='account'&&!p.savedLogin)throw Error('Enrolled helper disabled.');
 }
 if(![...gestures,...launches,'run_test','agent_status','client_status'].includes(a))throw Error('Unsupported guest operation.');
}
function proof(secret,row,args){
 return createHmac('sha256',secret).update(JSON.stringify([row.id,row.pid,row.slot,row.action,row.job,row.grantId,args])).digest('hex');
}
function enqueue(s,pid,slot,action,job,grantId,args={},secret){
 return s.tx(()=>{
  const p=authorize(s,pid,job,grantId);
  if(!slots.includes(slot))throw Error('Invalid guest slot.');
  permits(p,action);
  const id=randomUUID(),now=Date.now();
  for(const target of paired(action)?slots:[slot]){
   const name=p[target];
   if(!passive(action)){
    const lease=s.one('SELECT * FROM guest_leases WHERE guest=?',name);
    if(lease&&lease.expires>now&&lease.job!==(job||'manual'))throw Error('Another assignment controls this guest.');
    if(s.one("SELECT id FROM guest_runs WHERE (guest=? OR (pid=? AND action='run_test')) AND action NOT IN ('list_vms','get_status','agent_status','client_status') AND status IN ('queued','running')",name,pid))throw Error('Guest is busy. Wait for the current action.');
    s.q('INSERT OR REPLACE INTO guest_leases VALUES(?,?,?,?)',name,job||'manual',p.id,now+(p.timeout+60)*1000);
   }
  }
  s.q("INSERT INTO guest_runs(id,pid,job,grantId,slot,guest,action,status,created,detail) VALUES(?,?,?,?,?,?,?,'queued',?,'Queued')",
   id,pid,job,p.id,slot,p[slot],action,now);
  s.q('INSERT INTO guest_args(id,args) VALUES(?,?)',id,JSON.stringify({args,signature:secret?proof(secret,{id,pid,slot,action,job,grantId},args):null}));
  return id;
 });
}
function result(s,p,j,id){
 const row=s.one('SELECT r.*,a.result FROM guest_runs r LEFT JOIN guest_args a ON a.id=r.id WHERE r.id=? AND r.grantId=? AND r.job=?',id,p.id,j.id);
 if(!row)throw Error('Evidence unavailable for this assignment.');
 return {slot:row.slot,action:row.action,evidence:id,status:row.status,at:row.created,detail:row.detail,observations:JSON.parse(row.result||'null')};
}
export function registerGuestTool(server,s,j,root,secret=process.env.STUDIO_HOST_SESSION){
 const p=pair(s,j.pid);
 if(!agentAllowed(s,j,p))return;
 for(const [op,[description,inputSchema]] of Object.entries(api)){
  server.registerTool('guesthouse_'+op,{description,inputSchema,annotations:{readOnlyHint:['list_vms','get_status','client_status','agent_status','test_results'].includes(op),destructiveHint:false,openWorldHint:false}},async(args,extra)=>{
   let id;
   try{
    authorize(s,j.pid,j.id,p.id);
    const {slot,action}=request(op,args);
    if(op==='test_results')return {content:[{type:'text',text:JSON.stringify(result(s,p,j,args.evidence))}]};
    id=enqueue(s,j.pid,slot,action,j.id,p.id,args,secret);
    for(let i=0;i<(p.timeout+5)*5;i++){
     await pause(200,undefined,{signal:extra?.signal});
     const row=s.one('SELECT status,frames,detail FROM guest_runs WHERE id=?',id);
     if(!row||row.status==='blocked')throw Error(row?.detail||'Guest action stopped.');
     if(row.status!=='recorded')continue;
     authorize(s,j.pid,j.id,p.id);
     const content=[{type:'text',text:JSON.stringify(result(s,p,j,id))}];
     for(let n=1;n<=row.frames;n++)content.push({type:'image',mimeType:'image/jpeg',data:readFileSync(join(folder(root,id),n+'.jpg')).toString('base64')});
     return {content};
    }
    throw Error('Studio host timed out. Check the guest before repeating.');
   }catch(e){
    if(id)s.q("UPDATE guest_runs SET status='blocked',detail='Request cancelled or expired' WHERE id=? AND status IN ('queued','running')",id);
    return {isError:true,content:[{type:'text',text:e instanceof z.ZodError?'Invalid Guesthouse parameters.':e.code&&e.name!=='AbortError'?'Guest evidence unavailable.':e.message}]};
   }
  });
 }
}

function configuration(m){
 const chosen=validatePair(m.A,m.B);
 const settings=z.object({
  profile:z.enum(['observe','guest','publicorder']).default('observe'),
  agents:z.boolean().default(false),observe:z.boolean().default(false),automate:z.boolean().default(false),
  workers:z.boolean().default(false),privateServer:z.boolean().default(false),savedLogin:z.boolean().default(false),
  pin:z.number().int().min(0).max(9).default(0),power:z.boolean().default(false),limit:z.number().int().min(1).max(4).default(2),
  timeout:z.number().int().min(30).max(240).default(180),retention:z.number().int().min(1).max(30).default(7),
  recovery:z.enum(['pause','recheck']).default('pause')
 }).parse(m);
 if(settings.profile==='publicorder'&&(chosen.A!==names[0]||chosen.B!==names[1]))throw Error('Choose the two PublicOrder guests in numerical order.');
 if(settings.profile==='observe')settings.automate=false;
 if(settings.profile!=='guest')settings.pin=0;
 if(settings.profile!=='publicorder')settings.privateServer=settings.workers=settings.savedLogin=false;
 return {...chosen,...settings};
}
export function guestWorker(s,root,isRunning,client=guesthouse(),kit=publicOrder,secretFor){
 let closing=false,nextCleanup=0;
 const active=new Map();
 s.q("UPDATE guest_runs SET status='blocked',detail='Studio restarted. Inspect guest before repeating.' WHERE status IN ('queued','running')");
 s.q('DELETE FROM guest_leases');
 function release(job){
  s.q('DELETE FROM guest_leases WHERE job=?',job);
  s.q("UPDATE guest_runs SET status='blocked',detail='Assignment ended' WHERE job=? AND status IN ('queued','running')",job);
  for(const entry of active.values())if(entry.job===job)entry.controller.abort();
 }
 function revoke(p){
  s.q('DELETE FROM guest_leases WHERE grantId=?',p.id);
  s.q("UPDATE guest_runs SET status='blocked',detail='Guest control revoked' WHERE grantId=? AND status IN ('queued','running')",p.id);
  for(const entry of active.values())if(entry.grantId===p.id)entry.controller.abort();
  s.q('DELETE FROM settings WHERE name=?',key(p.pid));
  const legacy=s.one("SELECT value FROM settings WHERE name='guesthouse'");
  if(legacy&&JSON.parse(legacy.value).pid===p.pid)s.q("DELETE FROM settings WHERE name='guesthouse'");
 }
 async function bind(m){
  const path=s.project(m.pid)?.path;
  if(!path)throw Error('Select a linked project.');
  const previous=pair(s,m.pid);
  if(m.remove||m.stop){
   if(!previous)return;
   revoke(previous);
   if(m.stop)s.q('INSERT INTO settings(name,value) VALUES(?,?)',key(m.pid),JSON.stringify({...previous,id:randomUUID(),paused:true}));
   return;
  }
  const chosen=configuration(m);
  const guests=await client.list();
  for(const name of [m.A,m.B])if(guests.filter(g=>g.name===name).length!==1)throw Error('Select both machines from the Guesthouse list.');
  if(closing||pair(s,m.pid)?.id!==previous?.id||path!==s.project(m.pid)?.path)throw Error('Guesthouse settings changed. Reopen setup.');
  if(bindings(s).some(b=>b.pid!==m.pid&&[b.A,b.B].some(name=>[chosen.A,chosen.B].includes(name))))throw Error('A selected VM is already assigned to another project.');
  if(previous)revoke(previous);
  s.q('INSERT OR REPLACE INTO settings(name,value) VALUES(?,?)',key(m.pid),JSON.stringify({...chosen,pid:m.pid,path,id:randomUUID()}));
 }
 async function run(row){
  const {id,pid,slot,action,job,guest,grantId,created}=row;
  const frames=[],dir=folder(root,id),controller=new AbortController(),{signal}=controller;
  active.set(id,{controller,job,grantId});
  const guard=()=>{
   if(closing||signal.aborted||job&&!isRunning(job)||s.one('SELECT status FROM guest_runs WHERE id=?',id)?.status!=='running')
    throw Error('Guest request expired or stopped.');
   const p=authorize(s,pid,job,grantId);
   if(guest!==p[slot]||Date.now()-created>p.timeout*1000)throw Error('Request expired or VM changed.');
   permits(p,action);
   if (!passive(action))for(const name of paired(action)?[p.A,p.B]:[guest]){
    if(!s.one('SELECT guest FROM guest_leases WHERE guest=? AND job=? AND grantId=? AND expires>?',name,job||'manual',grantId,Date.now()))throw Error('Guest lease expired.');
   }
   return p;
  };
  let status='blocked',detail='',evidence=null,timer;
  try{
   const p=guard(),{args,signature}=JSON.parse(s.one('SELECT args FROM guest_args WHERE id=?',id).args);
   if(job&&secretFor){
    const secret=secretFor(job);
    if(!secret||signature!==proof(secret,row,args))throw Error('Guesthouse session expired. Start a fresh assignment.');
   }
   timer=setTimeout(()=>controller.abort(),Math.max(0,p.timeout*1000+created-Date.now()));
   const recent=(key,target,age=900000)=>{
    if(!z.string().uuid().safeParse(key).success||!s.one("SELECT id FROM guest_runs WHERE id=? AND grantId=? AND job=? AND slot=? AND action='capture' AND status='recorded' AND frames=1 AND created>?",key,grantId,job,target,Date.now()-age))throw Error('Use a fresh view of this guest from this assignment.');
    return {file:join(folder(root,key),'1.jpg'),slot:target};
   };
   if(['list_vms','get_status'].includes(action)){
    let machines;
    try{machines=await client.list()}catch(e){
     if(p.recovery!=='recheck')throw e;
    }
    if(p.recovery==='recheck'&&(!machines||slots.some(k=>!machines.some(g=>g.name===p[k]&&g.running)))){
     await pause(1000,undefined,{signal});guard();machines=await client.list();
    }
    const {path,id:grant,server,pid:project,...permissions}=p;
    evidence={permissions,guests:(action==='list_vms'?slots:[slot]).map(k=>({slot:k,...(machines.find(g=>g.name===p[k])||{available:false})}))};
    detail='Controller responded';
   }else if(action==='release_control'){
    s.q('DELETE FROM guest_leases WHERE guest=? AND job=? AND grantId=?',guest,job,grantId);detail='Control released';
   }else if(action==='agent_status'){
    evidence=(kit.workerStatus||kit.workers)();detail='Current worker receipts. Game login unverified.';
   }else if(action==='client_status'){
    evidence=await (kit.serverStatus||kit.server)(signal);detail='Server observations only. Confirm each guest window separately.';
   }else if(action==='run_test'&&args.test==='Relay'){
    const machines=await client.list();
    if(!slots.every(k=>machines.some(g=>g.name===p[k]&&g.running&&g.allowed)))throw Error('Both assigned guests must be running with MCP enabled.');
    evidence=await kit.relay(guard,signal);
    detail=evidence.recent?'Private link listening. Both peers checked in.':'Private link listening. Check peer status within two minutes.';
   }else if(action==='run_test'){
    const {test,observer='B',first,second}=args;
    if(!['Network','Views','Compare'].includes(test))throw Error('Unknown worker test.');
    if(test!=='Network'&&(!p.observe||first===second||!first||!second))throw Error('Two distinct gameplay views required.');
    const files=test==='Network'?{}:test==='Views'?{View01:recent(first,'A'),View02:recent(second,'B')}:
     {Before:recent(first,observer),After:recent(second,observer)};
    evidence=await kit.dispatch(test,observer==='A'?1:2,files,guard,signal,p.timeout);
    detail='Worker assessment. Verify gameplay independently.';
   }else{
    if(job&&gestures.includes(action))recent(args.view,slot,90000);
    if(action==='additional'&&args.highlightedView){
     recent(args.highlightedView,slot,90000);
     const last=s.all("SELECT r.id,r.action,a.args FROM guest_runs r JOIN guest_args a ON r.id=a.id WHERE r.grantId=? AND r.job=? AND r.slot=? AND r.status='recorded' AND r.action NOT IN ('list_vms','get_status','client_status','agent_status') ORDER BY r.rowid DESC LIMIT 2",grantId,job,slot);
     if(last[0]?.id!==args.highlightedView||last[1]?.action!=='hover')throw Error('Hover Launch Additional Client then confirm with a fresh guest view.');
     const coords=JSON.parse(last[1].args).args;
     const {width,height}=JSON.parse(readFileSync(join(folder(root,args.highlightedView),'run.json'),'utf8')).frames[0];
     args.confirmedHover={x:coords.x,y:coords.y,width,height};
    }
    if(action==='pinned')args.pin=p.pin;
    if(['worker','account'].includes(action))kit.checkLauncher(slot,action);
    if(action==='account'&&s.one("SELECT id FROM guest_runs WHERE guest=? AND action='account' AND id<>? AND created>?",guest,id,Date.now()-900000))throw Error('Sign-in already attempted. Stop for private verification.');
    if(['primary','additional','connect'].includes(action)){
     if(s.one("SELECT id FROM guest_runs WHERE pid=? AND id<>? AND action IN ('primary','additional','connect') AND status='running'",pid,id))throw Error('Wait for the other client launch and recheck the server.');
     kit.workers();
     const state=await kit.server(signal);
     if(state.Connected>=p.limit||action==='additional'&&(!state.DevModeConfigured||state.DistinctReportedSpawnSlots<2||state.DistinctReportedSpawnSlots!==state.Connected))throw Error('Client limit reached or primary clients not ready.');
     if(action!=='connect'&&s.one("SELECT id FROM guest_runs WHERE guest=? AND action=? AND status='recorded' AND created>?",guest,action,Date.now()-120000))throw Error('Launch already requested. Verify the guest first.');
    }
    detail=await client.execute(p,slot,action,guard,(label,bytes,meta)=>{
     guard();mkdirSync(dir,{recursive:true});
     const file=(frames.length+1)+'.jpg';
     writeFileSync(join(dir,file),bytes,{flag:'wx'});
     frames.push({file,label,...meta});
    },args,signal);
   }
   guard();status='recorded';
  }catch(e){detail=signal.aborted?'Request stopped or timed out.':e.code?'Local guest operation unavailable.':e.message.slice(0,250)}
  finally{
   clearTimeout(timer);active.delete(id);
   if(!closing){
    if((!job||status==='blocked')&&!passive(action))s.q('DELETE FROM guest_leases WHERE grantId=? AND job=? AND (guest=? OR ?=1)',grantId,job||'manual',guest,Number(action==='run_test'));
    if(frames.length)try{
     writeFileSync(join(dir,'run.json'),JSON.stringify({id,pid,job,slot,guest,action,status,detail,created,frames},null,2),{flag:'wx'});
    }catch{status='blocked';detail='Unable to save evidence metadata.'}
    s.q("UPDATE guest_runs SET status=?,detail=?,frames=? WHERE id=? AND status='running'",status,detail,frames.length,id);
    s.q('UPDATE guest_args SET result=? WHERE id=?',JSON.stringify(evidence),id);
   }
  }
 }
 function tick(){
  if(closing)return;
  for(const [id,{controller,job}] of active)if(job&&!isRunning(job)||s.one('SELECT status FROM guest_runs WHERE id=?',id)?.status!=='running')controller.abort();
  if(Date.now()>nextCleanup){
   nextCleanup=Date.now()+60000;
   s.q('DELETE FROM guest_leases WHERE expires<=?',Date.now());
   for(const row of s.all("SELECT id,pid,created FROM guest_runs WHERE created<? AND status IN ('recorded','blocked')",Date.now()-86400000)){
    if(!z.string().uuid().safeParse(row.id).success)continue;
    if(row.created<Date.now()-(pair(s,row.pid)?.retention||7)*86400000){
     try{rmSync(folder(root,row.id),{recursive:true,force:true});s.q('DELETE FROM guest_args WHERE id=?',row.id);s.q('DELETE FROM guest_runs WHERE id=?',row.id)}catch{}
    }
   }
  }
  for(const row of s.all("SELECT * FROM guest_runs WHERE status='queued'")){
   if(s.q("UPDATE guest_runs SET status='running',detail='Contacting Guesthouse' WHERE id=? AND status='queued'",row.id).changes)void run(row);
  }
 }
 return {
  tick,bind,list:client.list,release,
  queue(m){if(!['capture','smoke','primary','interact','start','stop'].includes(m.action))throw Error('Unsupported guest action.');enqueue(s,m.pid,m.slot,m.action,null,m.grantId);tick()},
  state(){return bindings(s).map(p=>({...p,leases:s.all('SELECT guest,job FROM guest_leases WHERE grantId=?',p.id),runs:s.all('SELECT * FROM guest_runs WHERE pid=? ORDER BY rowid DESC LIMIT 12',p.pid)}))},
  close(){closing=true;for(const {controller} of active.values())controller.abort();s.q('DELETE FROM guest_leases')}
 };
}
