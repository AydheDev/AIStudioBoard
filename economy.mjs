// Only local specialist jobs are comparable. Historical jobs keep their original
// counters, so feedback and price changes can be applied without retraining.
export const defaultWeights=[1,0.1,4];
export const minimum=3;
const windowSize=20;
const parse=value=>{try{return JSON.parse(value||'null')}catch{return null}};
export function saveEconomy(s,pid,{enabled,trials,rates}){
 if(!s.project(pid)||typeof enabled!=='boolean'||typeof trials!=='boolean'||!Array.isArray(rates)||rates.length>100)throw Error('Check model learning settings.');
 const seen=new Set();
 for(const row of rates){
  if(!Array.isArray(row)||row.length!==4||typeof row[0]!=='string'||!row[0].trim()||row[0].length>160||seen.has(row[0])||
   row.slice(1).some(n=>!Number.isFinite(n)||n<0||n>1e9)||!row[1]||!row[3])throw Error('Enter all three rates in the same units. Input and output must be positive.');
  seen.add(row[0]);
 }
 s.q('INSERT OR REPLACE INTO settings(name,value) VALUES(?,?)','economy:'+pid,JSON.stringify({enabled,trials,rates}));
}
export function saveOutcome(s,j,{pid,extraFixes,outcome}){
 if(!j||j.pid!==pid||!(j.phase==='worker'||j.phase==='custom'||j.apiMember)||!['completed','review','failed','passed'].includes(j.status)||
  !['auto','usable','unusable','exclude'].includes(outcome)||!Number.isInteger(extraFixes)||extraFixes<0||extraFixes>99)throw Error('Select a finished specialist assignment and enter 0–99 additional fixes.');
 s.q('UPDATE jobs SET extraFixes=?,outcome=? WHERE id=?',extraFixes,outcome,j.id);
}
export function recordWork(s,j,ms,usage){
 if(j.phase!=='worker'&&!j.apiMember)return;
 const pair=JSON.stringify([j.model,j.effort]);
 const valid=[usage.input_tokens,usage.cached_input_tokens,usage.output_tokens].every(n=>Number.isSafeInteger(n)&&n>=0)&&usage.input_tokens>=usage.cached_input_tokens&&usage.output_tokens>0;
 s.q("UPDATE jobs SET workMs=workMs+?,meterTurns=meterTurns+1,meterPair=CASE WHEN ? AND (meterPair IS NULL OR meterPair=?) THEN ? ELSE 'mixed' END WHERE id=?",Math.max(1,Math.round(ms)),Number(valid),pair,pair,j.id);
}

export function category(p,role){
 const a=p.assignment||{};
 const shared=a.focus!=='verification'&&(a.inputs>=2||a.consumers>=2||!!a.risk&&['diagnosis','design'].includes(a.focus));
 const type=a.focus||role.trim().toLowerCase().replace(/\s+/g,' ');
 const access=p.access==='full'||p.delivery?'edit':p.access==='chat'?'chat':'read';
 return [type,a.complexity||'standard',access,shared?'shared':'focused'].join(' · ');
}
function sample(j){
 if(j.outcome==='exclude'||!j.model||!j.effort||!j.outputs||j.inputs<j.cached||j.cached<0||j.outputs<0)return;
 const p=parse(j.policy)||{};
 if(!p.assignment){
  // Plans before 0.6.16 recorded complexity but usually no work type.
  const tasks=parse(j.parentPlan);
  const t=Array.isArray(tasks)&&tasks.find(t=>t.role===j.role);
  if(!t||!t.complexity)return;
  p.assignment={complexity:t.complexity,focus:t.focus,inputs:t.dependsOn?.length||0,consumers:tasks.filter(x=>x.dependsOn?.includes(tasks.indexOf(t)+1)).length};
 }
 let ms=j.workMs;
 if(j.meterTurns){
  if(j.turns!==j.meterTurns||j.meterPair!==JSON.stringify([j.model,j.effort]))return;
 }else{
  // Do not infer run time from queues, owner waits, testing or approval.
  if(j.turns!==1||j.attempt||j.questionSeq||!j.firstTurn||j.stops&&!j.testAt&&j.outcome==='auto')return;
  ms=(j.testAt||j.ended)-j.firstTurn;
 }
 if(!Number.isFinite(ms)||ms<=0)return;
 const explicit=j.outcome==='usable'||j.outcome==='unusable';
 if(!explicit&&!['completed','passed'].includes(j.status)&&!j.testFailed)return;
 const ok=explicit?j.outcome==='usable':['completed','passed'].includes(j.status);
 return {group:category(p,j.role),model:j.model,effort:j.effort,ms,ok,
  fixes:j.attempt+j.extraFixes,explicit,fresh:j.inputs-j.cached,cached:j.cached,output:j.outputs};
}
export function history(s,pid){
 const config=parse(s.one('SELECT value FROM settings WHERE name=?','economy:'+pid)?.value)||{enabled:true,trials:false,rates:[]};
 const jobs=s.all(`SELECT j.id,j.role,j.model,j.effort,j.policy,j.status,j.ended,j.attempt,j.extraFixes,j.outcome,j.questionSeq,
  j.inputs,j.cached,j.outputs,j.workMs,j.meterTurns,j.meterPair,manager.plan parentPlan,
  (SELECT count(*) FROM events WHERE job=j.id AND kind='turn') turns,
  (SELECT min(at) FROM events WHERE job=j.id AND kind='turn') firstTurn,
  (SELECT min(at) FROM events WHERE job=j.id AND kind='test') testAt,
  EXISTS(SELECT 1 FROM events WHERE job=j.id AND kind='stop') stops,
  EXISTS(SELECT 1 FROM checks WHERE task=j.id AND status='failed') testFailed
  FROM jobs j LEFT JOIN jobs manager ON manager.id=j.lead AND manager.pid=j.pid
  WHERE j.pid=? AND (j.phase='worker' OR j.apiMember=1) AND j.status IN ('completed','passed','failed','review')
  ORDER BY j.ended DESC,j.rowid DESC LIMIT 1000`,pid);
 const groups=new Map();
 for(const j of jobs){
  const x=sample(j);if(!x)continue;
  const key=JSON.stringify([x.group,x.model,x.effort]);
  if(!groups.has(key))groups.set(key,[]);
  const group=groups.get(key);
  if(group.length<windowSize)group.push(x);
 }
 return {...config,rows:[...groups.values()].map(list=>summarize(list,config.rates))};
}
function summarize(list,rates){
 const {group,model,effort}=list[0],n=list.length;
 const rate=rates.find(row=>row[0]===model)?.slice(1);
 const [a,b,c]=rate||defaultWeights;
 const costs=list.map(x=>x.fresh*a+x.cached*b+x.output*c).sort((a,b)=>a-b);
 const sum=k=>list.reduce((total,x)=>total+Number(x[k]),0);
 const wins=sum('ok');
 return {group,model,effort,n,wins,explicit:sum('explicit'),fixes:sum('fixes'),ms:sum('ms'),
  fresh:sum('fresh'),cached:sum('cached'),output:sum('output'),priced:!!rate,
  cost:wins?costs.reduce((a,b)=>a+b,0)/wins:null,median:(costs[Math.floor(n/2)]+costs[Math.floor((n-1)/2)])/2};
}

// Charge failed runs against useful results. Require both typical and aggregate
// improvement, so a single long job cannot push the whole project to a new model.
export function selectFromHistory(base,options,group,profile,trial){
 if(!profile?.enabled)return base;
 const rows=profile.rows.filter(r=>r.group===group);
 const find=o=>rows.find(r=>r.model===o.model&&r.effort===o.effort);
 const source=find(base);
 if(!source||source.n<minimum)return base;
 const better=options.map(find).filter(r=>r&&r.n>=minimum&&r.wins>=minimum&&r.priced===source.priced&&
  r.wins/r.n>=source.wins/source.n&&r.fixes/r.n<=source.fixes/source.n&&
  r.ms/r.wins<=1.25*source.ms/Math.max(1,source.wins)&&
  (!source.wins||r.cost<=0.85*source.cost&&r.median<source.median))
  .sort((a,b)=>a.cost-b.cost||a.ms/a.wins-b.ms/b.wins)[0];
 if(better){
  const gain=source.wins?Math.round(100*(1-better.cost/source.cost))+'% lower '+(better.priced?'estimated cost':'weighted usage'):'more usable results';
  return {model:better.model,effort:better.effort,reason:'Project history · '+gain+' per usable result · '+better.n+' vs '+source.n+' runs · '+better.model+' · '+better.effort};
 }
 if(profile.trials&&trial){
  const alt=find(trial);
  if((alt?.n||0)<minimum&&(!alt||alt.wins===alt.n&&!alt.fixes)&&source.n>=minimum*((alt?.n||0)+1))
   return {...trial,reason:'Project comparison · '+((alt?.n||0)+1)+'/'+minimum+' · '+trial.model+' · '+trial.effort};
 }
 return base;
}
