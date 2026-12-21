import {member} from './team.mjs';
// A finite set of detail levels keeps the type readable even on dense boards.
// width, height, horizontal gap, vertical gap, section spacing
export const levels=[
 [106,44,14,7,54],[128,58,18,10,68],[154,76,22,12,76],
 [178,96,26,16,88],[214,116,32,20,104],[258,142,38,24,116]
];
// A parent precedes its descendants. A missing, archived or cyclic link cannot
// hide an assignment. Include handoff and dependency edges as well as team leads.
function forest(jobs,deps){
 const byId=new Map(jobs.map(j=>[j.id,j])),children=new Map(),parent=new Map(),links=[],sources=new Map();
 const link=(a,b,kind)=>{
  if(!byId.has(a)||!byId.has(b)||a===b||sources.get(b)?.has(a))return;
  if(!sources.has(b))sources.set(b,new Set());
  sources.get(b).add(a);
  links.push({from:a,to:b,kind});
  if(parent.has(b))return;
  parent.set(b,a);
  if(!children.has(a))children.set(a,[]);
  children.get(a).push(b);
 };
 for(const j of jobs){
  link(j.lead,j.id,'lead');
  link(j.source,j.id,'handoff');
 }
 for(const d of deps)link(d.parent,d.child,'dependency');
 const seen=new Set(),groups=[];
 const visit=id=>{
  if(seen.has(id))return;
  const stack=[id],group=[];
  while(stack.length){
   const key=stack.pop();
   if(seen.has(key))continue;
   seen.add(key);group.push(key);
   const list=children.get(key)||[];
   for(let i=list.length-1;i>=0;i--)stack.push(list[i]);
  }
  groups.push(group);links.push({from:null,to:id,kind:'bridge'});
 };
 for(const j of jobs)if(!parent.has(j.id))visit(j.id);
 for(const j of jobs)visit(j.id);
 return {groups,links,parent};
}
// Keep independent teams in separate blocks. Within a team rank by lead,
 // with prerequisites used only when the agent has no reporting line.
export function layout(jobs,deps,w,h,offset=0){
 if(!jobs.length)return {nodes:[],links:[],extent:0,index:0};
 const sorted=jobs.slice().sort((a,b)=>(a.created||0)-(b.created||0)||a.id.localeCompare(b.id));
 const {groups,links,parent}=forest(sorted,deps);
 const rows=[],singles=[],chats=[],byId=new Map(sorted.map(j=>[j.id,j]));
 for(const group of groups){
  if(group.length===1){
   (byId.get(group[0]).phase==='ask'?chats:singles).push(group[0]);continue;
  }
  const depth=new Map(),team=[];
  for(const id of group){
   const rank=(depth.get(parent.get(id))??-1)+1;
   depth.set(id,rank);(team[rank]??=[]).push(id);
  }
  for(const ids of team)rows.push({ids,section:ids===team[0]?'Project team':''});
 }
 if(singles.length)rows.push({ids:singles,section:'Assignments'});
 if(chats.length)rows.push({ids:chats,section:'Director'});
 function place(i){
  const [min,height,gap,dy]=levels[i],cols=Math.max(1,Math.floor((w-12+gap)/(min+gap)));
  const width=Math.max(1,Math.min(Math.floor(min*1.25),Math.floor((w-12+gap)/Math.min(cols,Math.max(...rows.map(r=>r.ids.length))))-gap));
  const nodes=[],headings=[];
  let y=0;
  for(const {ids,section} of rows){
   if(section){headings.push({y,section});y+=26}
   for(let first=0;first<ids.length;first+=cols){
    const part=ids.slice(first,first+cols),left=(w-part.length*(width+gap)+gap)/2;
    part.forEach((id,k)=>nodes.push({id,x:Math.floor(left+k*(width+gap)),y,w:width,h:height}));
    y+=height+(rows.length>1?Math.max(24,dy):dy);
   }
  }
  return {nodes,headings,extent:y,index:i,links:links.filter(l=>l.from!==null)};
 }
 let fit=0;
 for(let i=1;i<=4;i++)if(w>=levels[i][0]+12&&place(i).extent<=h)fit=i;
 const index=Math.max(0,Math.min(levels.length-1,fit+offset));
 return {...place(index),fit};
}

function wire(a,b,w){
 const x=p=>p.x+p.w/2;
 if(a.y===b.y){
  const base=a.y+a.h,track=base+12;
  return 'M'+x(a)+' '+base+' V'+track+' H'+x(b)+' V'+(base+2);
 }
 const start=a.y+a.h,end=b.y;
 if(end-start<=28&&end>start)
  return 'M'+x(a)+' '+start+' V'+(start+end)/2+' H'+x(b)+' V'+(end-2);
 const gutter=x(b)<w/2?3:w-3;
 return 'M'+x(a)+' '+start+' v9 H'+gutter+' V'+(end-9)+' H'+x(b)+' V'+(end-2);
}
// Resolve waits from current job links, rather than guessing from a role or title.
export function explainWaits(jobs,deps,checks=[]){
 const byId=new Map(jobs.map(j=>[j.id,j])),inputs=new Map();
 function add(id,from){
  if(!byId.has(from))return;
  if(!inputs.has(id))inputs.set(id,new Set());
  inputs.get(id).add(from);
 }
 for(const j of jobs){add(j.id,j.source);add(j.lead,j.id)}
 for(const d of deps)add(d.child,d.parent);
 const user=detail=>({who:'you',detail});
 function reason(j){
  if(j.bridge==='goalReview')return user('Review the saved brief, guidance and access. No team assignment has started.');
  if(j.canRecover&&j.bridge==='queued')return user('Desktop has not started the message. Recover it here to review it as a team goal, or leave it queued.');
  if(j.status==='paused'&&j.question)return user(j.question);
  if(j.status==='review'&&/target branch or commit changed/i.test(j.problem||''))return user('Git changed since this assignment started. Check the current branch and saved worktree. Replying keeps the previous changes separate.');
  if(j.status==='review')return user(/diff .*--check|Git check failed/i.test(j.problem||'')?'Git stopped before testing. Inspect the saved changes and retry the Git check.':j.bridge==='locked'?'Retry this message when the other app releases the chat.':'This assignment stopped. Check the issue below before continuing.');
  if(j.status==='approval')return user(j.phase==='director'?'Approve or reject the proposed assignments.':j.phase==='wrap'?'Review the completed goal.':'Review the proposed merge.');
  if(j.status==='paused')return user(j.activity||'Resume or cancel this task.');
  if(!['waiting','queued'].includes(j.status))return;
  if(j.retryAt)return {who:'chat access',detail:'Another app has this chat. Your request is saved and will retry automatically.'};
  if(['sending','queued','responding'].includes(j.bridge))return {who:'ChatGPT',detail:j.activity||'Waiting for the same conversation in ChatGPT.'};
  const test=checks.find(c=>c.task===j.id&&['approval','queued','running'].includes(c.status));
  if(test?.status==='approval'||j.activity?.includes('Run once'))return user('Approve the test here or select Run once in Tests.');
  if(test||/Testing candidate|Waiting for candidate tests|Test queued/.test(j.activity))return {who:'tests',detail:j.activity||'Waiting for the test runner.'};
  const pending=[...(inputs.get(j.id)||[])].map(id=>byId.get(id)).filter(x=>['queued','running','waiting','paused','approval'].includes(x.status));
  const lead=byId.get(j.lead);
  if(['paused','approval'].includes(lead?.status))pending.push(lead);
  if(pending.length){
   const needs=pending.filter(x=>['approval','paused'].includes(x.status));
   const targets=needs.length?needs:pending;
   const names=targets.map(x=>x.role+' ('+x.status+')').join(', ');
   return {who:needs.length?'you':targets.length===1?'agent':'agents',
    detail:(needs.length?'Your action is needed on ':'Waiting for ')+names+'.',ids:targets.map(x=>x.id)};
  }
  if(j.status==='waiting')return {who:'queue',detail:j.activity||'Waiting for the scheduler.'};
 }
 return jobs.map(j=>({...j,wait:reason(j)}));
}

// Network represents people, History represents assignments. Resolve aliases
// after choosing the current assignment so older goals keep their reporting line.
export function networkJobs(jobs,links){
 const groups=new Map(),aliases=new Map(),out=[],heads=new Set();
 const priority=j=>j.status==='approval'||j.status==='paused'&&j.activity==='Awaiting your approval to start'||j.status==='waiting'&&j.wait?.who==='you'&&!j.wait.ids?6:({running:5,waiting:3,queued:2,paused:1})[j.status]||0;
 const key=(j,id)=>JSON.stringify([j.pid,j.origin||j.pid,id]);
 for(const j of jobs){
  const id=member(j);
  if(!id){out.push(j);heads.add(j.id);continue}
  const k=key(j,id),g=groups.get(k);
  if(!g){groups.set(k,{head:j,created:j.created,ids:[j.id]});continue}
  g.ids.push(j.id);
  if(priority(j)>priority(g.head)||priority(j)===priority(g.head)&&(j.created||0)>(g.head.created||0))g.head=j;
  if(j.created<g.created)g.created=j.created;
 }
 for(const {head,ids,created} of groups.values()){
  heads.add(head.id);
  for(const id of ids)aliases.set(id,head.id);
  const parent=member(head)==='manager'?'director':head.phase==='worker'||head.apiMember?'manager':null;
  const lead=parent?groups.get(key(head,parent))?.head.id||head.lead:head.lead;
  out.push({...head,created,lead,assignments:ids.length});
 }
 const ref=id=>aliases.get(id)??id;
 return {jobs:out.map(j=>({...j,lead:ref(j.lead),source:ref(j.source)})),
  links:links.filter(d=>heads.has(d.child)).map(d=>({...d,parent:ref(d.parent)})).filter(d=>d.parent!==d.child)};
}
export function networkView(host,{esc,icon,avatar,label,drawTask}){
 let offset=0,pan=null,signature='',lastW=0,lastH=0,current='',sections=[],deps=[],frame=0;
 const folded=new Set(),sessions=new Set();
 const graph=()=>host.querySelector('.graph');
 const focused=()=>document.body.classList.contains('mapFocus');
 const controls=()=>'<div class="mapControls"><span class="mapTip">Solid lines show delegation · Dashed arrows show dependencies</span><button class="mapDirector" data-act="fold">'+icon('messages',15)+' Director</button><div class="row">'+
  '<button data-map="less" aria-label="Smaller cards" title="Smaller cards">−</button>'+
  '<button data-map="fit" title="Fit to the available space" aria-pressed="'+(offset===0)+'">Fit</button>'+
  '<button data-map="more" aria-label="Larger cards" title="Larger cards">+</button>'+
  '<button data-map="expand" title="'+(focused()?'Exit expanded view (Esc)':'Use the whole window')+'">'+
  '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="'+
  (focused()?'M7 2v5H2m11-5v5h5M2 13h5v5m11-5h-5v5':'M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5')+'"/></svg>'+(focused()?'Restore':'Expand')+'</button></div></div>';
 function card(j,n){
  const wait=j.wait;
  const info=[j.role,j.assignments>1?j.assignments+' assignments':'',j.status,wait?.detail,j.title,[j.model,j.effort].filter(Boolean).join(' · '),j.activity].filter(Boolean).join('\n');
  return '<button class="node" data-task="'+esc(j.id)+'" data-state="'+esc(j.status)+'" aria-label="'+esc(info)+'" style="left:'+n.x+'px;top:'+n.y+'px;width:'+n.w+'px;height:'+n.h+'px">'+
   '<span class="mapRole">'+avatar(j.role)+'<b>'+esc(j.role)+'</b>'+label(j.status)+'</span>'+
   '<span class="mapTitle">'+esc(wait&&n.h<96?'Waiting for '+wait.who:j.title)+'</span><small class="mapModel">'+(wait?'<span class="label '+j.status+'">'+esc('Waiting for '+wait.who)+'</span>':label(j.status))+'<span>'+esc(wait?'':[j.model,j.effort].filter(Boolean).join(' · '))+'</span></small>'+
   '<small class="mapUpdate">'+esc(wait?.detail||j.activity||j.latest||j.result||'')+'</small></button>';
 }
 function paint(){
  frame=0;
  const scroller=graph();if(!scroller)return;
  hidePreview();
  lastW=scroller.clientWidth;lastH=scroller.clientHeight;
  let min=5,max=0;
  for(const canvas of scroller.querySelectorAll('.mapCanvas')){
   const w=canvas.clientWidth;
   if(!w)continue;
   const section=sections[Number(canvas.dataset.group)],list=section.local;
   const room=Math.max(120,lastH-canvas.closest('.branch').querySelector('summary').offsetHeight-(section.observed.length?38:0)-6);
   const g=layout(list,deps,w,room,offset);
   const marker='dep'+canvas.dataset.group;
   const jobs=new Map(list.map(j=>[j.id,j])),points=new Map(g.nodes.map(n=>[n.id,n]));
   min=Math.min(min,g.index);max=Math.max(max,g.index);
   const paths=g.links.map(l=>{
    const a=points.get(l.from),b=points.get(l.to);
    return '<path data-from="'+esc(l.from||'')+'" data-to="'+esc(l.to)+'" '+(l.kind==='dependency'?'marker-end="url(#'+marker+')" ':'')+'class="'+l.kind+(jobs.get(l.to).status==='running'?' busy':'')+'" d="'+wire(a,b,w,g)+'"/>';
   }).join('');
   const markup='<svg aria-hidden="true" class="mapLines" width="'+w+'" height="'+g.extent+'">'+'<defs><marker id="'+marker+'" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><polygon points="0,0 8,4 0,8" fill="#92abd8"/></marker></defs>'+paths+'</svg>'+
    g.headings.map(r=>'<div style="position:absolute;left:10px;top:'+r.y+'px;color:var(--muted);font-size:12px;line-height:24px">'+r.section+'</div>').join('')+
    g.nodes.map(n=>card(jobs.get(n.id),n)).join('');
   canvas.style.height=g.extent+'px';
   canvas.dataset.level=g.index;
   canvas.classList.toggle('doubleTitle',g.nodes[0].h>=(g.index===0?60:74));
   if(markup!==canvas._last){
    const selected=canvas.contains(document.activeElement)&&document.activeElement.dataset.task;
    canvas.innerHTML=markup;canvas._last=markup;
    if(selected)canvas.querySelector('[data-task="'+CSS.escape(selected)+'"]')?.focus({preventScroll:true});
   }
  }
  host.querySelector('[data-map="less"]').disabled=max===0;
  host.querySelector('[data-map="more"]').disabled=min===levels.length-1;
  host.querySelector('[data-map="fit"]').setAttribute('aria-pressed',String(offset===0));
 }
 function resize(){
  const el=graph();
  if(!el||lastW===el.clientWidth&&lastH===el.clientHeight||frame)return;
  frame=requestAnimationFrame(paint);
 }
 const watch=new ResizeObserver(resize);
 function refresh(reset=false){
  if(!host.classList.contains('networkView'))return;
  const scroll=reset?0:graph()?.scrollTop||0;
  const key=document.activeElement?.dataset.map,selected=document.activeElement?.dataset.task;
  const html=sections.map(({project:p,local,observed},i)=>{
   const open=!folded.has(p.id);
   const title='<summary><span>'+esc(p.name)+'</span> <small>'+local.length+' node'+(local.length===1?'':'s')+'</small></summary>';
   const outside=observed.length?'<details class="otherSessions" data-sessions="'+esc(p.id)+'" '+(sessions.has(p.id)?'open':'')+'><summary>Other sessions · '+observed.length+'</summary>'+observed.map(drawTask).join('')+'</details>':'';
   return '<details data-branch="'+esc(p.id)+'" class="branch panel" '+(open?'open':'')+'>'+title+
    (local.length?'<div class="mapCanvas" data-group="'+i+'"></div>':outside?'':'<p class="hint">No team assigned yet.</p>')+outside+'</details>';
  }).join('');
  watch.disconnect();
  host.innerHTML=controls()+'<div class="graph" tabindex="0" aria-label="Project networks">'+html+'</div>';
  watch.observe(graph());graph().addEventListener('scroll',hidePreview);paint();graph().scrollTop=scroll;
  if(key)host.querySelector('[data-map="'+key+'"]')?.focus({preventScroll:true});
  if(selected)host.querySelector('[data-task="'+CSS.escape(selected)+'"]')?.focus({preventScroll:true});
 }
 function show(projects,jobs,external,links,projectId){
  if(pan){pan.pending=[projects,jobs,external,links,projectId];return}
  const reset=current!==projectId||!graph();
  if(reset)offset=0;
  current=projectId;
  document.body.classList.add('mapping');host.classList.add('networkView');
  ({jobs,links}=networkJobs(jobs,links));
  sections=projects.map(project=>({project,local:jobs.filter(j=>j.pid===project.id),observed:external.filter(t=>(t.pid||'unassigned')===project.id)}));
  deps=links;
  const sig=JSON.stringify([sections.map(({project,local,observed})=>[project.id,project.name,
    local.map(j=>[j.id,j.lead,j.source,j.title,j.role,j.status,j.model,j.effort,j.activity,j.wait,(j.latest||j.result||'').slice(0,110)]),
    observed.map(drawTask)]),deps]);
  if(!reset&&sig===signature)return;
  signature=sig;refresh(reset);
 }
 function leave(){
  if(!host.classList.contains('networkView'))return;
  hidePreview();watch.disconnect();cancelAnimationFrame(frame);frame=0;pan=null;
  document.body.classList.remove('mapping','mapFocus','mapChat');
  host.classList.remove('networkView');signature='';current='';sections=[];
 }
 function change(cmd){
  if(cmd==='expand'){
   document.body.classList.toggle('mapFocus');
   document.body.classList.remove('mapChat');refresh();return;
  }
  const el=graph(),before=el.scrollHeight;
  const relative=(el.scrollTop+el.clientHeight/2)/before;
  offset=cmd==='fit'?0:Math.max(-4,Math.min(5,offset+(cmd==='more'?1:-1)));
  paint();
  el.scrollTop=cmd==='fit'?0:relative*el.scrollHeight-el.clientHeight/2;
 }
 host.addEventListener('click',e=>{
  hidePreview();
  const cmd=e.target.closest('[data-map]')?.dataset.map;
  if(cmd)change(cmd);
 });
 host.addEventListener('toggle',e=>{
  const el=e.target,{branch,sessions:id}=el.dataset;
  if(!el.isConnected||!branch&&!id)return;
  if(branch){
   if(el.open!==folded.has(branch))return;
   if(el.open)folded.delete(branch);else folded.add(branch);
   paint();
  }
  else if(el.open)sessions.add(id);else sessions.delete(id);
 },true);
 host.addEventListener('wheel',e=>{
  if(!graph()||!(e.ctrlKey||e.metaKey))return;
  e.preventDefault();
  const cmd=e.deltaY<0?'more':'less';
  if(e.deltaY&&!host.querySelector('[data-map="'+cmd+'"]').disabled)change(cmd);
 },{passive:false});
 host.addEventListener('pointerdown',e=>{
  const el=graph();
  if(!el||e.button||!e.target.closest('.mapCanvas')||e.target.closest('.node')||el.scrollHeight<=el.clientHeight)return;
  pan={y:e.clientY,top:el.scrollTop};el.setPointerCapture(e.pointerId);el.classList.add('grabbing');
 });
 host.addEventListener('pointermove',e=>{if(pan)graph().scrollTop=pan.top+pan.y-e.clientY});
 host.addEventListener('lostpointercapture',()=>{
  const pending=pan?.pending;
  pan=null;graph()?.classList.remove('grabbing');
  if(pending)show(...pending);
 });
 let previewTimer;
 function hidePreview(){
  clearTimeout(previewTimer);
  host.querySelector('.mapPreview')?.remove();
 }
 function preview(node,canvas){
  const j=sections[Number(canvas.dataset.group)].local.find(j=>j.id===node.dataset.task);
  if(!j||!node.isConnected)return;
  const tip=document.createElement('div');
  tip.className='mapPreview';tip.setAttribute('aria-hidden','true');
  tip.innerHTML='<div class="between">'+label(j.status)+'<span>'+esc([j.model,j.effort].filter(Boolean).join(' · '))+'</span></div><strong>'+esc(j.role)+'</strong><p>'+esc(j.title)+'</p>'+
    (j.wait||j.activity?'<small>'+esc(j.wait?.detail||j.activity.slice(0,120))+'</small>':'');
  host.appendChild(tip);
  const rect=node.getBoundingClientRect(),size=tip.getBoundingClientRect();
  const x=Math.max(8,Math.min(innerWidth-size.width-8,rect.left+(rect.width-size.width)/2));
  const y=rect.bottom+size.height+12<=innerHeight?rect.bottom+8:rect.top-size.height-8;
  tip.style.left=x+'px';tip.style.top=Math.max(6,y)+'px';
 }
 function highlight(e){
  hidePreview();
  const canvas=e.target.closest('.mapCanvas');if(!canvas)return;
  const id=e.type==='pointerover'||e.type==='focusin'?e.target.closest('.node')?.dataset.task:null;
  if(id){
   const node=e.target.closest('.node');
   previewTimer=setTimeout(()=>preview(node,canvas),e.type==='focusin'?0:280);
  }
  const related=new Set([id]);
  canvas.classList.toggle('tracing',!!id);
  for(const p of canvas.querySelectorAll('path[data-from]')){
   const near=!!id&&(p.dataset.from===id||p.dataset.to===id);
   p.classList.toggle('lit',near);
   if(near){related.add(p.dataset.from);related.add(p.dataset.to)}
  }
  for(const node of canvas.querySelectorAll('.node'))node.classList.toggle('lit',related.has(node.dataset.task));
 }
 for(const name of ['pointerover','pointerout','focusin','focusout'])host.addEventListener(name,e=>{
  const node=e.target.closest('.node');
  if(node&&!node.contains(e.relatedTarget))highlight(e);
 });
 return {show,leave,restore:()=>{if(focused())change('expand')}};
}
