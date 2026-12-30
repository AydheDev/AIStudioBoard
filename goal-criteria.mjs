// Shared by the Delegate preview and the store. Only the current owner brief
// is a draft source. Attachments, reports and model-written plans stay separate.
export const outcomes=['unknown','passed','failed','inconclusive','blocked'];
export const maxCriteria=24;
const constraint=/^(?:constraints?|do not|don['’]t|never|avoid|without|no|only|keep|preserve|must not|use only|stay within)\b/i;
const qualified=/\b(?:if|unless|when|until|before|after|except|without|not|never|no|avoid|only|don['’]t)\b/i;
const action=/^(?:verify|test|check|confirm|ensure|validate|measure|show|demonstrate|report|compare|record|capture|add|fix|build|create|implement|update|deliver|document|remove|support)\b/i;
function evidence(text){
 if(/^(?:compare|measure|benchmark)\b/i.test(text))return 'Recorded values, conditions and comparison';
 if(/^(?:create|write|deliver|document|report)\b/i.test(text))return 'Deliverable and a review against the request';
 if(/^(?:add|fix|implement|update|remove|build)\b/i.test(text))return 'Changed artifact and a focused regression check';
 if(/^(?:test|demonstrate|show)\b/i.test(text))return 'Steps, expected behavior and observed result';
 if(/^(?:verify|check|confirm|validate)\b/i.test(text))return 'Observed state and the source used to verify it';
 return 'Direct observation or test result for this check';
}
function clauses(line,short){
 // Keep a restriction with everything it governs. Splitting the tail of
 // "check X, do not add Y and remove Z" would reverse the owner's intent.
 if(constraint.test(line))return [line];
 const parts=line.split(/(,\s+(?:and\s+)?|\s+and\s+)/i);
 const limit=parts.findIndex((part,i)=>i>0&&i%2===0&&constraint.test(part));
 if(limit>0){
  const prefix=parts.slice(0,limit-1).join('');
  if(!qualified.test(prefix))return [...clauses(prefix,short),parts.slice(limit).join('')];
 }
 if(qualified.test(line))return [line];
 // Split short enumerations and independent actions, keeping qualifiers
 // such as "on Windows and Linux" with their subject.
 const list=short&&parts.length>=5&&!/\b(?:on|in|for|with|from|to|using|across|under)\b/i.test(parts[0])&&
  parts.every(x=>x.split(/\s+/).length<=8);
 const result=[parts[0]];
 for(let i=2;i<parts.length;i+=2){
  const part=parts[i];
  if(list||action.test(part))result.push(part);
  else result[result.length-1]+=parts[i-1]+part;
 }
 return result;
}
export function draftGoal(request){
 const constraints=[],checks=[];
 const lines=request.trim().replace(/^\s*\d+[.)]\s+/gm,'').split(/(?:\r?\n|;|(?<=[.!?])\s)+/);
 for(const line of lines){
  const text=line.replace(/^\s*[-*•]\s+/,'').trim();
  if(!text)continue;
  for(const part of clauses(text,lines.length<=8)){
   if(constraint.test(part))constraints.push(part);
   else if(part&&!checks.includes(part))checks.push(part);
  }
 }
 // For long procedures prefer explicit checks to individual setup steps.
 // The full brief always travels with the goal, even beyond the draft limit.
 const explicit=checks.filter(x=>action.test(x));
 const selected=checks.length>8&&explicit.length>=3?explicit:checks;
 if(!selected.length)selected.push(request.trim());
 return {constraints:constraints.join('\n'),criteria:selected.slice(0,maxCriteria).map(requirement=>({requirement,expectedEvidence:evidence(requirement)}))};
}

function field(value,max,optional=false){
 if(typeof value!=='string'||value.length>max||(!optional&&!value.trim()))throw Error('Check the goal requirements and expected evidence.');
 return value.trim();
}
// IDs are local to one Director goal. Never recycle a removed check or
// import an assessment from a new request, even when reusing a brief.
function requirements(input,previous){
 const {constraints,criteria}=input;
 if(!Array.isArray(criteria)||!criteria.length||criteria.length>maxCriteria)throw Error('Use 1 to '+maxCriteria+' goal checks.');
 let nextId=previous?.nextId??1;
 const seen=new Set();
 const rows=criteria.map(row=>{
  const old=previous?.criteria.find(c=>c.id===row.id);
  if(row.id!=null&&(!old||seen.has(row.id)))throw Error('Reopen the current goal checks.');
  const id=old?.id??'C'+nextId++;
  seen.add(id);
  const requirement=field(row.requirement,5000),expectedEvidence=field(row.expectedEvidence,500);
  const unchanged=old&&old.requirement===requirement&&old.expectedEvidence===expectedEvidence;
  if(row.outcome!==undefined&&!outcomes.includes(row.outcome))throw Error('Choose a valid outcome.');
  const outcome=unchanged?(row.outcome??old.outcome):'unknown';
  return {id,requirement,expectedEvidence,outcome};
 });
 if(rows.reduce((n,c)=>n+c.requirement.length+c.expectedEvidence.length,0)>20000)throw Error('Shorten the goal checks to 20,000 characters.');
 return {constraints:field(constraints,5000,true),criteria:rows,nextId};
}
export function createGoal(request,draft=draftGoal(request)){
 return {request,owner:'Studio Director',revision:1,...requirements(draft)};
}
export function reviseGoal(goal,edit){
 if(edit.revision!==goal.revision)throw Error('Goal checks changed. Reopen the current goal.');
 const next={...goal,...requirements(edit,goal)};
 if(JSON.stringify(next)!==JSON.stringify(goal))next.revision++;
 return next;
}
export function readGoal(job){
 if(!job?.goal||!['route','wrap'].includes(job.phase)||job.lead)return null;
 try{
  const goal=JSON.parse(job.goal);
  if(goal.request!==job.brief||goal.owner!=='Studio Director'||!Number.isSafeInteger(goal.revision)||goal.revision<1||
     !Number.isSafeInteger(goal.nextId)||!Array.isArray(goal.criteria)||
     !goal.criteria.every(c=>/^C[1-9]\d*$/.test(c.id)&&Number(c.id.slice(1))<goal.nextId))return null;
  return {request:goal.request,owner:goal.owner,revision:goal.revision,...requirements(goal,goal)};
 }catch{return null}
}
