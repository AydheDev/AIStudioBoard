// Explicit live acceptance. Uses a temporary Git project and a private engine profile.
// No installed board state is opened. Uses the signed-in CLI and its allowance.
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const folder=mkdtempSync(join(tmpdir(),'studio-game-')),profile=mkdtempSync(join(tmpdir(),'studio-work-'));
const network=process.argv.includes('--network');
const packed=process.argv[2],probe=network||process.argv.includes('--probe');
const git=(...args)=>execFileSync('git',['-C',folder,'-c','user.name=Fixture','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{windowsHide:true});
git('init','-q');git('commit','-q','--allow-empty','-m','Game fixture');
const exe=packed&&!packed.startsWith('--')?resolve(packed,'Studio Board.exe'):null;
if(exe)assert.ok(existsSync(resolve(packed,'isolated-test.marker')));
const child=spawn(exe||process.execPath,exe?['--verify-guest-engine',randomUUID()]:['engine.cjs'],{windowsHide:true,env:{...process.env,STUDIO_BOARD_DATA:profile}});
const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
const start=Date.now();
console.log('Fixture',folder);
child.stderr.on('data',b=>console.error(String(b).slice(-450)));
let step=0,pid,ready,board,finished,peak=0;
const changes=new Map(),seen=new Set();
function finish(err){
 if(finished)return;
 finished=true;clearTimeout(timer);
 if(err){console.error(err);process.exitCode=1}
 send({type:'shutdown'});child.stdin.end();
}
child.on('exit',code=>{if(!finished||code)process.exitCode=1;clearTimeout(timer);console.log('Exit',code)});
const timer=setTimeout(()=>finish(Error('Live test deadline')),12*60000);
createInterface({input:child.stdout}).on('line',line=>{
 if(finished)return;
 try{
 const m=JSON.parse(line);
 if(m.type==='problem')throw Error(m.message);
 if(m.type==='monitor'&&m.models?.length)ready=true;
 if(m.type==='board')board=m;
 if(!board)return;
 const p=board.projects.find(x=>x.name==='Game validation');
 const pair=board.guesthouse.find(g=>g.pid===pid);
 if(!step){step++;send({type:'add',name:'Game validation',folder})}
 if(p&&step===1){pid=p.id;step++;send({type:'automation',pid,enabled:true,path:folder,expected:null,confirmed:true})}
 if(p?.runtime.enabled&&step===2){step++;send({type:'guestBind',pid,A:'FiveM-Tiny11-01',B:'FiveM-Tiny11-02',profile:network?'publicorder':'observe',workers:network,privateServer:network,automate:network,agents:true,observe:true,retention:1,recovery:'recheck'})}
 if(pair&&ready&&step===3){
  step++;
  const brief=network?'Run a network-only verification using Studio MCP. Use agent_access, guesthouse_list_vms, guesthouse_get_status for A and B, guesthouse_agent_status and guesthouse_client_status. Use guesthouse_run_test with test Network once. Report each result and any limitations. Release controls A and B with guesthouse_release_control. Do not launch applications, operate guest input, change settings or access images or credentials. Use a shell command only to write just 42 to score.txt in the temporary project and verify it.':probe?'Use Studio agent_access, guesthouse_list_vms and guesthouse_get_status for slots A and B. Release both. Run a shell command to write just 42 to score.txt in this temporary folder and verify. No VM input, images or power operations. Report the result.':
  'Test a game scoring module in this temporary project. Delegate exactly three tasks. Two independent parallel workers: Physics owns score.cjs and writes module.exports = n => n * 2. Config owns level.json and writes {"points":21}. Use exclusive relative output paths for both. Third QA depends on both and owns result.txt. QA must first run one shell command Start-Sleep -Seconds 67 to simulate a long silent game build, then run the actual Node code, write only the computed number 42 to result.txt, use Studio guesthouse_list_vms and guesthouse_get_status for A and B then guesthouse_release_control for A and B. No VM input, images, power, login or game launches. No commits. Verify all files, guest status and handoffs before finishing.';
  send({type:'new',pid,kind:probe?'ask':'goal',delivery:'full',runtimeId:p.runtime.id,brief,overrides:{cap:3,minutes:1,budget:2}});
 }
 if(step<4||m.type!=='board')return;
 const jobs=m.jobs.filter(x=>x.pid===pid);
 peak=Math.max(peak,jobs.filter(x=>x.phase==='worker'&&x.status==='running').length);
 for(const e of m.events.filter(e=>e.kind==='heartbeat'&&!seen.has(e.seq))){seen.add(e.seq);console.log('Heartbeat',e.body)}
 for(const j of jobs){
  const state=[j.phase,j.status,j.activity,j.problem].join(' ');
  if(changes.get(j.id)!==state){console.log(Math.round((Date.now()-start)/1000),j.role,state);changes.set(j.id,state)}
 }
 for(const r of pair.runs)if(!seen.has(r.id)&&['recorded','blocked'].includes(r.status)){seen.add(r.id);console.log('VM',r.slot,r.action,r.status,r.detail)}
 const root=jobs.find(x=>!x.lead);
 if(!root||jobs.some(x=>['running','queued'].includes(x.status)))return;
 if(jobs.some(x=>['paused','approval'].includes(x.status)))throw Error('Unexpected permission wait');
 if(root.status==='waiting')return;
 console.log('Final',root.result?.slice(0,600),'peak',peak);
 assert.equal(root.status,'completed');
 assert.equal(readFileSync(join(folder,probe?'score.txt':'result.txt'),'utf8').trim(),'42');
 for(const k of ['list_vmsA','get_statusA','get_statusB','release_controlA','release_controlB'])assert.ok(pair.runs.some(r=>r.status==='recorded'&&r.action+r.slot===k),k);
 if(network)for(const action of ['agent_status','client_status','run_test'])assert.ok(pair.runs.some(r=>r.status==='recorded'&&r.action===action),action);
 assert.equal(pair.leases.length,0);
 for(const j of jobs)assert.ok(m.events.some(e=>e.job===j.id&&e.kind==='access'&&e.body.includes('danger-full-access')),j.role);
 if(!probe){const qa=jobs.find(j=>j.role==='QA'||j.phase==='worker'&&j.received);
 assert.ok(qa.ended-qa.started>60000&&JSON.parse(qa.policy).minutes===1);
 assert.ok(m.events.some(e=>e.job===qa.id&&e.kind==='heartbeat'&&/confirm|still running/.test(e.body)),'long operation heartbeat');assert.equal(JSON.parse(jobs.find(x=>x.phase==='collect').verification).outcome,'verified');const pairJobs=jobs.filter(j=>j.phase==='worker'&&!m.deps.some(d=>d.child===j.id));
 assert.equal(pairJobs.length,2);
 const times=kind=>pairJobs.map(j=>m.events.find(e=>e.job===j.id&&e.kind===kind)?.at);
 const overlap=Math.min(...times('turnComplete'))-Math.max(...times('turn'));
 assert.ok(overlap>0);console.log('Observed concurrent turns (ms)',overlap);
 assert.equal(peak,2);assert.equal(jobs.length,5);assert.ok(jobs.find(j=>j.phase==='collect')?.received)}
 console.log('PASS');finish();
 }catch(e){finish(e)}
});
