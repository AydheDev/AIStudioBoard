// Opt-in test for the isolated installer. Use the same engine messages as the
// desktop, never an installed profile or direct database writes.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {join,resolve} from 'node:path';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';

const [install,project,mode='discovery',id=randomUUID()]=process.argv.slice(2);
assert.ok(['discovery','recheck','live'].includes(mode)&&existsSync(join(install,'isolated-test.marker')));
const full=mode==='live';
const app=spawn(join(resolve(install),'Studio Board.exe'),['--verify-guest-engine',id],{windowsHide:true,stdio:['pipe','pipe','pipe']});
const send=body=>app.stdin.write(JSON.stringify(body)+'\n');
const timeout=setTimeout(()=>{console.error('Acceptance timeout');process.exitCode=1;app.stdin.end()},full?1800000:360000);
const seen=new Set(),recorded=new Set();
let grantId,pid,added=false,configured=false,ready=false,sent=false,job,finished=false;
console.log('Isolated profile',id);
const brief='Use only Studio MCP. Call guesthouse_list_vms, guesthouse_get_status for A and B, guesthouse_agent_status, guesthouse_client_status.'+(mode==='recheck'?' Recheck both displays with guesthouse_get_view when allowed.':'')+' Release both controls. No input, no login or power commands. Report only counts and blocked checks.';
function progress(){
 if(!pid||!ready||!configured||sent)return;
 sent=true;
 if(full)return send({type:'guestAcceptance',pid,grantId});
 send({type:'new',pid,kind:mode==='discovery'?'ask':'custom',role:'Multiplayer QA planner',brief,title:'Guesthouse acceptance '+mode,delivery:'read',overrides:{minutes:full?28:5}});
}
function finish(ok){
 if(finished)return;
 finished=true;process.exitCode=ok?0:1;clearTimeout(timeout);send({type:'shutdown'});app.stdin.end();
}
app.once('exit',code=>{clearTimeout(timeout);if(!finished||code)process.exitCode=1;console.log('Engine exit',code)});
app.stdin.on('error',()=>{process.exitCode=1});
app.stderr.on('data',()=>{});
createInterface({input:app.stdout}).on('line',line=>{
 const m=JSON.parse(line);
 if(!sent&&m.type!=='monitor'&&m.type!=='board')console.log('Startup',m.type,m.action||'');
 if(!sent&&m.type==='monitor'&&m.error)console.error('Model status',m.error.slice(0,100));
 if(finished)return;
 if(m.type==='problem'){console.error(m.message.slice(0,200));return finish(false)}
 if(m.type==='monitor'&&m.models?.length)ready=true;
 if(m.type==='accepted'&&m.action==='new'){job=m.focus;console.log('Assignment accepted')}
 if(m.type==='board'){
  const p= m.projects.find(p=>p.name==='GTAV_PublicOrder');
  if(!p&&!added){added=true;send({type:'add',name:'GTAV_PublicOrder',folder:resolve(project)})}
  if(p&&!pid){
   pid=p.id;
   const binding=m.guesthouse.find(g=>g.pid===pid);
   if(binding&&mode==='recheck')configured=true;
   else send({type:'guestBind',pid,A:'FiveM-Tiny11-01',B:'FiveM-Tiny11-02',profile:'publicorder',agents:true,workers:true,privateServer:true,observe:true,automate:full,savedLogin:full,power:false,limit:4,timeout:210,retention:1});
  }
  const task=m.jobs.find(j=>j.id===job);
  const team=new Set([job]);
  if(full)for(const j of m.jobs.toReversed())if(team.has(j.lead))team.add(j.id);
  if(task?.activity?.startsWith('MCP')&&!seen.has('event:'+task.activity)){console.log(task.activity);seen.add('event:'+task.activity)}
  const pair=m.guesthouse.find(g=>g.pid===pid);
  grantId=pair?.id;
  for(const r of (pair?.runs||[]).toReversed()){
   if(!job||!team.has(r.job)||seen.has(r.id)||!['recorded','blocked'].includes(r.status))continue;
   seen.add(r.id);if(r.status==='recorded')recorded.add(r.action+r.slot);console.log(r.slot,r.action,r.status,r.detail);
  }
  if(task&&!['queued','running','waiting'].includes(task.status)){
   console.log('Assignment',task.phase,task.status,task.problem||'', 'leases',pair?.leases.length);
   console.log((task.result||'').replace(/[\w.+-]+@[\w.-]+/g,'[private]').slice(0,1400));
   const required=['list_vmsA','agent_statusA','client_statusA','release_controlA','release_controlB',...(mode==='discovery'?['get_statusA','get_statusB']:['captureA','captureB'])];
   const exercised=(task.status==='completed'||full&&task.status==='approval'&&task.received)&&required.every(k=>recorded.has(k))&&pair.leases.length===0;
   console.log('Tool exercise',exercised?'complete':'incomplete');
   if(full)console.log('Live results require independent review of gameplay and fresh server evidence.');
   finish(exercised);
   if(full&&exercised)process.exitCode=2; // requires independent live acceptance review
  }
 }
 if(m.type==='guestBind')configured=true;
 progress();
});
