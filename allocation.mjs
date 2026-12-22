import {category,selectFromHistory} from './economy.mjs';
// Shared by the scheduler and plan preview. Never infer prices from model versions.
export const levels=['none','minimal','low','medium','high','xhigh','max','ultra','persistent'];
export const budgetHelp=[
 '',
 'Use the lightest model at minimum effort.',
 'High for planning. Prefer Sol for focused work and Astra Medium for shared decisions.',
 'Balance the manager’s choices with task complexity and dependencies.',
 'Spend more reasoning on difficult work and verification.',
 'Use the default model at its highest available effort.'
];

export function specialistPolicy(policy,task,tasks){
 const number=tasks.indexOf(task)+1;
 const consumers=tasks.filter(t=>t.dependsOn?.includes(number)).length;
 const assignment={
  ...(task.outputs?{outputs:task.outputs}:{}),complexity:task.complexity||'standard',model:task.model,effort:task.effort,
  inputs:task.dependsOn?.length||0,consumers,focus:task.focus,risk:task.risk
 };
 // The manager's own selection must never force the whole team onto one model.
 const {specialistOverrides=[],nextChoice,model,effort,...shared}=policy;
 const manual=specialistOverrides.find(x=>x.index===number-1&&x.role===task.role);
 return {...shared,coordination:false,assignment,model:manual?.model||'',effort:manual?.effort||'',
  ...(manual?{max:'persistent'}:{})};
}

const sol=/(?:^|-)sol(?:-|$)/i,astra=/(?:^|-)astra(?:-|$)/i;
const light=/(?:^|-)(?:mini|nano|luna)(?:-|$)/i;
const supported=(m,p)=>levels.filter(e=>m.efforts.includes(e)&&levels.indexOf(e)<=levels.indexOf(p.max||'high'));
const newest=(list,family)=>list.filter(m=>family.test(m.id)).sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true}))[0];

function allocation(catalog,p,complexity,task){
 const lead=p.coordination&&!p.assignment;
 const balanced=p.budget===3;
 const routine=complexity==='routine',complex=complexity==='complex';
 const review=task.focus==='verification';
 // Cross-team implementation mistakes cause rework. A final checklist alone
 // is not integration, even if it needs all prior results.
 const boundary=complex&&!review&&(task.inputs>=2||task.consumers>=2);
 const uncertain=complex&&['design','diagnosis'].includes(task.focus)&&!!task.risk?.trim();
 const strategic=lead||boundary||uncertain;
 const pool=catalog.filter(m=>supported(m,p).length);
 const def=pool.find(m=>m.default)||pool[0];
 const strong=newest(pool,astra)||def;
 const coding=newest(pool,sol)||pool.find(m=>light.test(m.id));
 const preference=pool.find(m=>m.id===task.model);
 const preferStrong=strategic||balanced&&complex&&(!preference||astra.test(preference.id));
 let m=preferStrong?strong:coding||strong;
 if(!m)throw Error('No compatible reasoning level. Check Settings.');
 let why=lead?'Team planning and review':boundary?(task.inputs>=2?'Combines several handoffs':'Several tasks depend on this work'):
  uncertain?'Complex '+task.focus+' · '+task.risk:review?'Focused verification':routine?'Routine task':complex?'Focused complex work':'Scoped work';
 // Never raise a worker to Astra High just because a manager requested it.
 // Use a compatible alternative if the selected model cannot run below the ceiling.
 const target=model=>lead?'high':routine?'low':!complex?'medium':balanced||sol.test(model.id)?'high':'medium';
 const fits=model=>supported(model,p).some(e=>levels.indexOf(e)<=levels.indexOf(target(model)));
 if(!fits(m)){
  const other=[coding,strong,...pool].find(x=>x&&fits(x));
  if(other)m=other;
  else {
   m=pool.slice().sort((a,b)=>levels.indexOf(supported(a,p)[0])-levels.indexOf(supported(b,p)[0]))[0];
   why+=' · lowest supported effort';
  }
 }
 const allowed=supported(m,p);
 const cap=levels.indexOf(target(m));
 const floor=levels.indexOf(complex?'medium':'low');
 const suggested=levels.indexOf(task.effort);
 const take=!lead&&!strategic&&preference===m&&suggested>=floor&&suggested<=cap&&allowed.includes(task.effort);
 const effort=take?task.effort:allowed.filter(e=>levels.indexOf(e)<=cap).at(-1)||allowed[0];
 return {model:m.id,effort,reason:why+' · '+p.budget+'/5 · '+m.id+' · '+effort};
}

export function choose(catalog,p,complexity=p.assignment?.complexity||'standard',suggestion=p.assignment||{}){
 const budget=p.budget??3;
 if(!p.model&&!p.effort&&(budget===2||budget===3&&(p.assignment||p.coordination&&!suggestion.model)))return allocation(catalog,p,complexity,suggestion);
 const def=catalog.find(m=>m.default)||catalog[0];
 const lean=newest(catalog.filter(m=>supported(m,p).length),sol)||catalog.find(m=>light.test(m.id)&&supported(m,p).length)||def;
 const recommended=catalog.find(m=>m.id===suggestion.model);
 const m=p.model?catalog.find(m=>m.id===p.model):
  budget===1?lean:budget===5?def:recommended||((complexity==='routine'||budget===2&&complexity==='standard')?lean:def);
 if(!m)throw Error('Select a model currently available in Codex.');
 const possible=supported(m,p);
 if(!possible.length)throw Error('No compatible reasoning level. Check Settings.');
 const rank={routine:0,standard:1,complex:2}[complexity]??1;
 const target=[null,[possible[0],possible[0],possible[0]],['low','low','medium'],
  ['low',m.effort,'high'],['medium','high','xhigh'],[possible.at(-1),possible.at(-1),possible.at(-1)]][budget][rank];
 const proposed=budget>1&&budget<5&&recommended===m&&possible.includes(suggestion.effort);
 const desired=p.effort||(proposed?suggestion.effort:target);
 if(p.effort&&!possible.includes(p.effort))throw Error('Selected effort exceeds the limit or is unavailable on this model.');
 const effort=possible.find(e=>levels.indexOf(e)>=levels.indexOf(desired))||possible.at(-1);
 const source=p.model||p.effort?'Explicit preference':proposed?'Manager selection':'Automatic selection';
 return {model:m.id,effort,reason:source+' · '+complexity+' task · '+budget+'/5 · '+m.id+' · '+effort};
}

// Use the same decision in plan review, manager dispatch and the assignment API.
export function routeSpecialist(catalog,p,role,profile){
 const base=choose(catalog,p);
 if(!profile?.enabled||p.budget!==2||!p.assignment||p.model||p.effort||p.coordination)return base;
 const group=category(p,role);
 const complex=p.assignment.complexity==='complex';
 const routine=p.assignment.complexity==='routine';
 const options=[];
 for(const family of [sol,astra]){
  const model=newest(catalog,family);
  if(!model)continue;
  const candidates=routine?['low']:complex&&family===sol?['medium','high']:['medium'];
  for(const effort of candidates){
   if(supported(model,p).includes(effort))options.push({model:model.id,effort});
  }
 }
 // Optional comparisons run a normal assignment once. Never experiment
 // on shared contracts, high-risk decisions or complex implementation.
 const trial=!complex&&!p.assignment.risk&&group.endsWith(' · focused')&&p.assignment.focus==='implementation'
  ?options.find(o=>o.model!==base.model&&o.effort===base.effort):null;
 return selectFromHistory(base,options,group,profile,trial);
}
