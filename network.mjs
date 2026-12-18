// A finite set of detail levels keeps the type readable even on dense boards.
// width, height, horizontal lane, vertical gap, height reserved for the bridge
export const levels=[
 [106,44,14,7,54],[128,58,18,10,68],[154,76,22,12,76],
 [178,96,26,16,88],[214,116,32,20,104],[258,142,38,24,116]
];
function geometry(n,w,h,index){
 const [minWidth,minH,gap,dy,band]=levels[index];
 const maxCols=Math.max(1,Math.floor((w-8)/(minWidth+gap)));
 const rows=Math.max(n>1?2:1,Math.ceil(n/maxCols));
 const cols=Math.ceil(n/rows);
 const top=Math.ceil(rows/2),bottom=rows-top;
 const stride=Math.min(minWidth*1.28+gap,(w-8)/cols);
 const width=Math.max(1,Math.floor(stride-gap));
 const minHeight=minH*rows+dy*(rows-Math.min(2,rows))+band+16;
 const bonus=Math.min(20,Math.floor(Math.max(0,h-minHeight)*.72/rows));
 const height=minH+bonus;
 const extra=Math.min(28,Math.max(0,(h-minHeight-bonus*rows)/(rows+1)));
 const pitch=height+dy+extra,span=k=>k?k*pitch-dy-extra:0;
 const natural=span(top)+span(bottom)+band+extra+16;
 const mid=8+span(top)+(band+extra)/2;
 return {cols,top,bottom,width,height,gap,stride,pitch,mid,band:band+extra,minHeight,extent:Math.ceil(natural)};
}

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
 return {groups,links};
}
export function layout(jobs,deps,w,h,offset=0){
 if(!jobs.length)return {nodes:[],links:[],extent:0,index:0};
 let fit=0;
 for(let i=1;i<=4;i++){
  const g=geometry(jobs.length,w,h,i);
  if(g.width>=levels[i][0]&&g.minHeight<=h)fit=i;
 }
 const index=Math.max(0,Math.min(levels.length-1,fit+offset));
 const g=geometry(jobs.length,w,h,index);
 const {groups,links}=forest(jobs,deps);
 const nodes=[],lanes=[];
 // Each arm runs outward from the centre. Give the middle arms the spare
 // nodes, leaving open space in the corners rather than a ragged final row.
 for(const [side,capacity] of [[-1,g.top],[1,g.bottom]]){
  if(!capacity)continue;
  for(let i=0;i<g.cols;i++)lanes.push({side,col:i,room:capacity,ids:[]});
 }
 const centre=(g.cols-1)/2;
 const priority=lanes.slice().sort((a,b)=>Math.abs(a.col-centre)-Math.abs(b.col-centre)||a.side-b.side);
 let spare=g.cols*(g.top+g.bottom)-jobs.length;
 for(let i=priority.length-1;spare>0;i=(i+priority.length-1)%priority.length){
  if(priority[i].room){priority[i].room--;spare--}
 }
 // Pack connected families first, then fill the remaining slots in source order.
 const singles=[];
 for(const group of groups){
  if(group.length===1){singles.push(group[0]);continue}
  let next=0;
  while(next<group.length){
   const arm=priority.find(a=>a.room>=group.length-next)||priority.find(a=>a.room);
   const take=Math.min(arm.room,group.length-next);
   arm.ids.push(...group.slice(next,next+take));arm.room-=take;next+=take;
  }
 }
 let s=0;
 for(const a of lanes){
  a.ids.push(...singles.slice(s,s+a.room));s+=a.room;
  const x=Math.round(w/2+(a.col-centre)*g.stride-g.width/2);
  a.ids.forEach((id,k)=>{
   const cy=g.mid+a.side*(g.band/2+g.height/2+k*g.pitch);
   nodes.push({id,x,y:Math.round(cy-g.height/2),w:g.width,h:g.height,col:a.col,side:a.side,k});
  });
 }
 return {nodes,links,index,fit,extent:g.extent,mid:g.mid,gap:g.gap};
}

function wire(a,b,w,g){
 const y=p=>p.y+p.h/2,x=p=>p.x+p.w/2;
 const sx=p=>x(p)<w/2?1:-1,edge=p=>x(p)+sx(p)*p.w/2;
 const track=p=>edge(p)+sx(p)*g.gap*.38;
 const port=p=>p.side<0?p.y+p.h:p.y;
 if(!a&&b.k===0){
  const middle=(port(b)+g.mid)/2;
  return 'M'+w/2+' '+g.mid+' C'+w/2+' '+middle+' '+x(b)+' '+middle+' '+x(b)+' '+port(b);
 }
 if(a&&a.side===b.side&&a.col===b.col&&Math.abs(a.k-b.k)===1){
  return 'M'+x(a)+' '+y(a)+' V'+y(b);
 }
 // Run the long parts in the gutters so they never obscure other labels.
 const stem=(p,base)=>'M'+edge(p)+' '+y(p)+' Q'+track(p)+' '+y(p)+' '+track(p)+' '+(y(p)-p.side*10)+' L'+track(p)+' '+(base+p.side*15);
 const end=p=>' L'+track(p)+' '+(y(p)-p.side*10)+' Q'+track(p)+' '+y(p)+' '+edge(p)+' '+y(p);
 if(a&&a.side===b.side&&Math.abs(a.col-b.col)===1){
  const mid=(x(a)+x(b))/2;
  return 'M'+x(a)+' '+y(a)+' H'+mid+' V'+y(b)+' H'+x(b);
 }
 if(a&&a.col===b.col)return stem(a,y(a)-a.side*25)+end(b);
 const base=g.mid+(a?b.side*21:0);
 const start=a?stem(a,base):'M'+w/2+' '+base;
 return start+' C'+(a?track(a):w/2)+' '+base+' '+track(b)+' '+base+' '+track(b)+' '+(base+b.side*15)+end(b);
}

// Keep the mounted canvas during live updates. Recompute geometry only when
// content, display preference or the actual available space changes.
export function networkView(host,{esc,icon,avatar,label,drawTask}){
 let offset=0,pan=null,signature='',lastW=0,lastH=0,current='',sections=[],deps=[],frame=0;
 const folded=new Set(),sessions=new Set();
 const graph=()=>host.querySelector('.graph');
 const focused=()=>document.body.classList.contains('mapFocus');
 const controls=()=>'<div class="mapControls"><span class="mapTip">Select an agent to inspect its work</span><button class="mapDirector" data-act="fold">'+icon('messages',15)+' Director</button><div class="row">'+
  '<button data-map="less" aria-label="Smaller cards" title="Smaller cards">−</button>'+
  '<button data-map="fit" title="Fit to the available space" aria-pressed="'+(offset===0)+'">Fit</button>'+
  '<button data-map="more" aria-label="Larger cards" title="Larger cards">+</button>'+
  '<button data-map="expand" title="'+(focused()?'Exit expanded view (Esc)':'Use the whole window')+'">'+
  '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="'+
  (focused()?'M7 2v5H2m11-5v5h5M2 13h5v5m11-5h-5v5':'M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5')+'"/></svg>'+(focused()?'Restore':'Expand')+'</button></div></div>';
 function card(j,n){
  const info=[j.role,j.status,j.title,[j.model,j.effort].filter(Boolean).join(' · '),j.activity].filter(Boolean).join('\n');
  return '<button class="node" data-task="'+esc(j.id)+'" data-state="'+esc(j.status)+'" aria-label="'+esc(info)+'" style="left:'+n.x+'px;top:'+n.y+'px;width:'+n.w+'px;height:'+n.h+'px">'+
   '<span class="mapRole">'+avatar(j.role)+'<b>'+esc(j.role)+'</b>'+label(j.status)+'</span>'+
   '<span class="mapTitle">'+esc(j.title)+'</span><small class="mapModel">'+label(j.status)+'<span>'+esc([j.model,j.effort].filter(Boolean).join(' · '))+'</span></small>'+
   '<small class="mapUpdate">'+esc(j.activity||j.latest||j.result||'')+'</small></button>';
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
   const jobs=new Map(list.map(j=>[j.id,j])),points=new Map(g.nodes.map(n=>[n.id,n]));
   min=Math.min(min,g.index);max=Math.max(max,g.index);
   const paths=g.links.map(l=>{
    const a=points.get(l.from),b=points.get(l.to);
    return '<path data-from="'+esc(l.from||'')+'" data-to="'+esc(l.to)+'" class="'+l.kind+(jobs.get(l.to).status==='running'?' busy':'')+'" d="'+wire(a,b,w,g)+'"/>';
   }).join('');
   const markup='<svg aria-hidden="true" class="mapLines" width="'+w+'" height="'+g.extent+'">'+paths+'</svg>'+
    '<div class="mapHub" style="top:'+g.mid+'px">'+icon('network',16)+'Project bridge <span>MCP</span></div>'+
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
   const title='<summary><span>'+esc(p.name)+'</span> <small>'+local.length+' assignment'+(local.length===1?'':'s')+'</small></summary>';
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
  sections=projects.map(project=>({project,local:jobs.filter(j=>j.pid===project.id),observed:external.filter(t=>(t.pid||'unassigned')===project.id)}));
  deps=links;
  const sig=JSON.stringify([sections.map(({project,local,observed})=>[project.id,project.name,
    local.map(j=>[j.id,j.lead,j.source,j.title,j.role,j.status,j.model,j.effort,j.activity,(j.latest||j.result||'').slice(0,110)]),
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
    (j.activity?'<small>'+esc(j.activity.slice(0,120))+'</small>':'');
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
