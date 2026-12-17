let updateStatus='Checking signed releases';
let scale=1,opened='',startup=false,drag='',settingScope='',lastSent='',lastChat='',autoFocus=false,overrideTask='',editing='',formFrom='',replyTo='';
const opts=(items,id)=>items.map(([k,v])=>'<option value="'+esc(k)+'" '+(String(k)===String(id)?'selected':'')+'>'+esc(v)+'</option>').join('');
const options=(ss,id)=>opts(ss.map(s=>[s,s]),id);
const projectOptions=id=>opts(data.projects.map(p=>[p.id,p.name]),id);
const current=()=>pid!=='all'?pid:$('target').value||'lab';
const action=(a,t,css='clickable')=>'<button type="button" class="'+css+'" data-act="'+a+'">'+t+'</button>';
const btn=(a,id,t,css='clickable')=>'<button type="button" class="'+css+'" data-'+a+'="'+esc(id)+'">'+t+'</button>';
const chatLink=id=>id?btn('chat',id,'Open in ChatGPT ↗','link'):'';
const meta=t=>'<small class="model">'+esc([t.model,t.effort].filter(Boolean).join(' · ')||'Model unavailable')+'</small>';
const closed=j=>!live(j);
const jobTag=(j,txt)=>btn('task',j.id,esc(txt||j.title),'tasklink');
const direct=j=>['route','wrap','ask'].includes(j.phase);
const waiting=j=>['approval','review','failed','paused','interrupted'].includes(j.status);
const empty=(title,msg)=>'<div class="panel help"><h2>'+title+'</h2><p>'+msg+'</p></div>';
const chosen=()=>data.projects.filter(p=>pid==='all'||p.id===pid);
const latestAsk=k=>data.jobs.find(j=>j.phase==='ask'&&j.origin===k&&j.saved&&good(j));
const drafts=new Map();
function effortOptions(j,p,pin){
 const model=(fleet.models||[]).find(m=>m.id===(j?.model||p.settings.model))||(fleet.models||[]).find(m=>m.default);
 const levels=['none','minimal','low','medium','high','xhigh','max','ultra','persistent'];
 const ceiling=JSON.parse(j?.policy||'{}').max||p.settings.max;
 const values=(model?.efforts||['low','medium','high']).filter(v=>levels.indexOf(v)<=levels.indexOf(ceiling));
 return opts([['','Automatic'],...values.map(v=>[v,v])],pin||'');
}
function usage(j){
 const list=[j];for(const item of list)list.push(...data.jobs.filter(c=>c.lead===item.id));
 const sum=k=>list.reduce((a,b)=>a+Number(b[k]||0),0).toLocaleString();
 return '<div class="usage">'+(list.length>1?'Team · '+list.length+' chats':'This assignment')+' · '+sum('usage')+' tokens<br>'+sum('inputs')+' input · '+sum('cached')+' cached within input · '+sum('outputs')+' output</div>';
}
function changesPanel(j){
 const c=JSON.parse(j.changes||'null');if(!c)return '';
 const test=data.checks.find(x=>x.id===c.checkId);
 const label=c.stage==='merged'?'Merged · '+c.approval:c.stage==='approval'&&j.status==='approval'?'Awaiting approval':live(j)?c.stage:'Retained for review';
 return '<div class="panel changes"><b>'+esc(label)+'</b> · '+esc(c.kind)+'<br>'+esc(c.branch)+' → '+esc(c.target)+'<br>'+esc(c.commit?.slice(0,10)||c.base.slice(0,10))+' · '+esc(c.cleanup||c.path)+
 (test?'<br>Tests · '+esc(test.status)+' '+btn('seecheck',j.origin,'Open queue','link'):'')+
 (c.sensitive?'<p class="warning">Review required for sensitive changes.</p>':'')+
 (c.stats?'<details><summary>Review diff · '+c.files.length+' files</summary><pre class="patch">'+esc(c.stats+'\n'+c.patch+(c.truncated?'\nPreview truncated. Inspect the full commit in Git.':''))+'</pre></details>':'')+'</div>';
}
function drawDock(){
 const old=$('target').value;
 if(!$('target').matches(':focus'))$('target').innerHTML=projectOptions(pid!=='all'?pid:old);
 const p=pby($('target').value);
 if(!p)return;
 const ask=latestAsk(p.id),sel=$('chatPin'),delegating=$('intent').value==='goal';
 sel.parentElement.hidden=delegating;
 const menu=effortOptions(ask,p,ask?.pin||(!ask?drafts.get(p.id):''));
 if(!sel.matches(':focus')&&sel._menu!==menu){sel.innerHTML=menu;sel._menu=menu}
 $('using').textContent=p.settings.model||'Auto model';
 $('send').disabled=!available||!fleet.models?.length||!!lastSent;
 const rows=data.jobs.filter(j=>direct(j)&&j.origin===p.id).slice(0,16).reverse();
 const html=rows.map(j=>'<div class="question">'+esc(j.brief)+'</div><article><div class="between">'+jobTag(j,'Director')+label(j.status)+'</div><div class="speech">'+esc(j.result||j.latest||j.problem||j.activity||'Queued')+'</div>'+externalReply(j)+chatLink(j.saved&&j.thread)+'</article>').join('')||
 '<div class="intro">'+avatar('Studio Director')+'<h2>What’s next?</h2><p>Ask about '+esc(p.name)+' or delegate a goal. I’ll brief the manager and bring back the team’s findings.</p><button data-act="new" class="link">Set up a goal '+icon('arrow',13)+'</button></div>';
 if(lastChat!==html){const c=$('conversation'),bottom=c.scrollHeight-c.scrollTop-c.clientHeight<40;c.innerHTML=html;if(bottom||!lastChat)c.scrollTop=c.scrollHeight;lastChat=html}
}
function render(){
 const jobs=shown(),p=pby(pid),activeCount=fleet.tasks.filter(t=>(pid==='all'||t.pid===pid)&&t.status==='running').length;
 $('all').innerHTML=icon('all')+'All projects';$('all').className=p?'':'selected';
 $('projectList').innerHTML=data.projects.map((x,i)=>{
  const n=fleet.tasks.filter(t=>t.pid===x.id&&t.status==='running').length,c=colors[i%5];
  return '<button class="'+(pid===x.id?'selected':'')+'" data-project="'+x.id+'" title="'+esc(x.name)+'"><i class="projectTag" style="background:'+c+'26;color:'+c+';font-style:normal">'+esc(x.name[0].toUpperCase())+'</i><span>'+esc(x.name)+'</span>'+(n?'<b>'+n+'</b>':'')+'</button>';
 }).join('');
 $('heading').textContent=p?.name||'All projects';
 $('subtitle').textContent=activeCount+' running · '+jobs.filter(waiting).length+' need attention · '+(p?(p.path?'Git connected':'Briefs only'):data.projects.length+' projects');
 $('cli').textContent=available?'Codex connected':'CLI unavailable';$('online').style.color=available?'var(--green)':'var(--red)';
 $('new').disabled=!available||!fleet.models?.length;
 $('notice').textContent='Studio Board  0.5.1';
 for(const b of document.querySelectorAll('[data-tab]')){
   b.setAttribute('aria-pressed',b.dataset.tab===tab);
   if(b.dataset.tab==='inbox'){const n=jobs.filter(waiting).length;b.innerHTML=icon('inbox')+'Inbox'+(n?'<b>'+n+'</b>':'')}
 }
 drawDock();if(opened)drawInspect();
 if(drag)return;
 const shifts=new Map([...document.querySelectorAll('[data-branch]')].map(b=>[b.dataset.branch,b.scrollLeft]));
 const box=$('body'),old=box.querySelector('.scrollable'),sx=old?.scrollLeft||0,sy=old?.scrollTop||0;
 if(tab==='live')renderLive();
 else box.innerHTML=({board:kanban,network:network,inbox:inbox,history:historyList,messages:messages,knowledge:knowledge,tests:tests})[tab](jobs);
 for(const b of box.querySelectorAll('[data-branch]'))b.scrollLeft=shifts.get(b.dataset.branch)||0;
 const scroll=box.querySelector('.scrollable');if(scroll){scroll.scrollLeft=sx;scroll.scrollTop=sy}
}
function historyList(jobs){
 return jobs.length?'<div class="panel records">'+jobs.map(j=>'<button data-task="'+j.id+'">'+avatar(j.role)+'<div><b>'+esc(j.title)+'</b><p>'+esc(j.role)+' · '+esc(pby(j.pid)?.name)+'</p></div>'+label(j.status)+'<time>'+date(j.created)+'</time></button>').join('')+'</div>':empty('No saved tasks','Start a goal or ask the Director.');
}
function inbox(jobs){
 return jobs.some(waiting)?historyList(jobs.filter(waiting)):empty('You’re all caught up','Plans, goals, paused work and failed checks will appear here.');
}
function messages(jobs){
 const events=data.events.filter(e=>['publish','note','read','delegate','plan','relay'].includes(e.kind)&&(pid==='all'||jby(e.job)?.origin===pid));
 return events.map(e=>{
   const j=jby(e.job),to=jby(e.target),receipt=data.receipts.find(r=>r.seq===e.seq);
   return '<article class="panel message"><div class="between"><div class="row">'+avatar(j.role)+jobTag(j,j.role)+(to?icon('arrow')+jobTag(to,to.role):'')+'</div><time>'+date(e.at)+'</time></div><p class="text">'+esc(e.body)+'</p><p class="sub">'+esc(pby(j.origin)?.name)+(e.kind==='note'?(receipt?' · Read '+time(receipt.at):' · Delivered'):'')+'</p></article>';
 }).join('')||empty('No messages yet','The project bridge logs handoffs and receipts here.');
}
function kanban(jobs){
 const names=data.preferences.columns,cat=j=>names.includes(j.lane)?j.lane:names[good(j)?names.length-1:waiting(j)?Math.max(0,names.length-2):j.status==='running'?Math.min(1,names.length-1):0];
 return '<div class="between"><p class="hint">Drag to organise. Status follows actual execution.</p>'+action('settings','Edit columns','link')+'</div><div class="scrollable lanes">'+names.map((name,i)=>{
  const rows=jobs.filter(j=>cat(j)===name);
  return '<section class="lane" data-lane="'+esc(name)+'"><div class="between"><b><i class="dot" style="color:'+colors[i%5]+'"></i> '+esc(name)+'</b>'+rows.length+'</div>'+rows.map(j=>'<button draggable="true" class="panel kcard" data-task="'+j.id+'"><div class="person">'+avatar(j.role)+esc(j.role)+'</div><h3>'+esc(j.title)+'</h3><small>'+esc(pby(j.pid)?.name)+'</small>'+label(j.status)+'</button>').join('')+'</section>'
 }).join('')+'</div>';
}
const collapsed=new Set();
document.addEventListener('toggle',e=>{
 const el=e.target,id=el.dataset?.branch;
 if(!id||!el.isConnected)return;
 if(el.open)collapsed.delete(id);else collapsed.add(id);
},true);
function externalReply(j){
 const r=fleet.tasks.find(t=>t.job===j.id&&t.external);
 return r?.note?'<div class="micro">Latest in ChatGPT</div><p class="text">'+esc(r.note)+'</p>':'';
}
function network(jobs){
 const node=j=>'<button class="node '+(live(j)?'awake':'')+'" data-task="'+j.id+'"><div class="person">'+avatar(j.role)+'<div><b>'+esc(j.role)+'</b>'+label(j.status)+'</div></div><p>'+esc(j.title)+'</p>'+(scale>=.8?meta(j):'')+(scale>=1.12?'<small>'+esc((j.activity||j.latest||j.result||'').slice(0,95))+'</small>':'')+'</button>';
 const tree=j=>{
  const children=jobs.filter(k=>k.lead===j.id||(!k.lead&&k.source===j.id));
  return '<li class="'+(j.status==='running'?'pulse':'')+'">'+node(j)+(children.length?'<ul>'+children.map(tree).join('')+'</ul>':'')+'</li>';
 };
 const external=fleet.tasks.filter(t=>!t.job);
 const groups=chosen();
 if(pid==='all'&&external.some(t=>!t.pid))groups.push({id:'unassigned',name:'Unassigned'});
 const sections=groups.map(p=>{
   const observed=external.filter(t=>(t.pid||'unassigned')===p.id);
   const outside=observed.length?'<div class="micro">Other sessions · '+observed.length+'</div>'+observed.map(drawTask).join(''):'';
   const local=jobs.filter(j=>j.pid===p.id);
   const roots=local.filter(j=>!local.some(x=>x.id===(j.lead||j.source)));
   return '<details '+(collapsed.has(p.id)?'':'open')+' data-branch="'+p.id+'" class="branch panel"><summary>'+esc(p.name)+' <small> · '+local.length+' assignments</small></summary>'+(roots.length?'<div class="tree"><div class="hub">'+icon('messages')+' Project bridge · MCP</div><ul>'+roots.map(tree).join('')+'</ul></div>':outside?'':'<p class="hint">No team assigned yet.</p>')+outside+'</details>'
 }).join('');
 return '<div class="between"><p class="hint">Select an agent to inspect its work.</p><div class="row">'+action('out','−')+Math.round(scale*100)+'%'+action('in','+')+'</div></div><div class="scrollable graph"><div style="zoom:'+scale+'">'+sections+'</div></div>';
}
function knowledge(){
 const p=pby(current());if(!p)return '';
 const notes=data.memory.filter(n=>n.pid===p.id);
 return '<div class="between wrap"><select id="memoryProject">'+projectOptions(p.id)+'</select><div class="row">'+action('note','New note','primary')+action('backups','Backups')+'</div></div><p class="hint">Approved results and owner notes are available to this project’s agents.</p>'+ (notes.map(n=>'<article class="message panel"><div class="between"><b>'+esc(n.source.split(' · ')[0])+'</b><time>'+date(n.created)+'</time></div><p class="text">'+esc(n.body)+'</p></article>').join('')||empty('No notes yet','Add a project rule or accept a completed goal.'));
}
function tests(){
 const connected=chosen().some(p=>p.path);
 return (connected?'':'<p class="hint">Connect a Git repository in project Settings to run local tests.</p>')+'<div class="between"><h2>Test queue</h2>'+action('pilot','Test MCP handoff')+'</div><p class="hint">One validation at a time. Configure availability and a test command in Settings.</p>'+chosen().filter(p=>p.path).map(p=>'<div class="message panel between"><div><b>'+esc(p.name)+'</b><p class="sub">'+esc(p.settings.availability)+' · '+esc(p.settings.test||'No command configured')+'</p></div>'+(p.settings.test?btn('check',p.id,'Queue test'):btn('configure',p.id,'Set up'))+'</div>').join('')+data.checks.filter(c=>pid==='all'||c.pid===pid).map(c=>'<div class="message panel"><div class="between"><b>'+esc(pby(c.pid)?.name)+'</b>'+label(c.status)+'</div>'+(c.task?jobTag(jby(c.task),'Candidate · '+jby(c.task).title):'')+'<p class="text">'+esc(c.details)+'</p>'+(['queued','approval','running'].includes(c.status)?btn('stoptest',c.id,'Cancel'):'')+(c.status==='approval'?btn('runtest',c.id,'Run once'):'')+(['failed','passed','review'].includes(c.status)?btn('analyse',c.id,'Ask a tester'):'')+'</div>').join('');
}

function drawInspect(){
 const j=jby(opened);if(!j)return;
 const box=$('inspect'),p=pby(j.origin),events=data.events.filter(e=>e.job===j.id||e.target===j.id).slice(0,20);
 const children=data.jobs.filter(x=>x.lead===j.id).reverse(),deps=data.deps.filter(e=>e.child===j.id).map(d=>jby(d.parent));
 const related=[...new Set([jby(j.lead),jby(j.source),...deps,...children].filter(Boolean))];
 const t=fleet.tasks.find(t=>t.job===j.id);
 const candidate=JSON.parse(j.changes||'null');
 const html='<div class="between"><div class="person">'+avatar(j.role)+'<h2>'+esc(j.role)+'</h2></div><div class="row">'+action('float','⇱','link')+action('close','✕','link')+'</div></div>'+
 '<h2 class="desc">'+esc(j.title)+'</h2><div class="between wrap">'+label(j.status)+btn('move',j.key,icon('folder')+esc(pby(j.pid)?.name),'link')+'</div>'+
 '<div class="meta">'+meta(j)+chatLink(j.saved&&j.thread)+'</div>'+
 '<p class="hint">'+esc(j.reason||'Historical task')+' · '+(j.usage?Number(j.usage).toLocaleString()+' reported tokens':'No token report')+' · '+['Low','Normal','High'][j.priority]+' priority</p>'+
 usage(j)+
 ((j.saved||live(j))?'<label class="between pinrow">Chat reasoning · next turn<select data-pin="'+j.id+'">'+effortOptions(j,p,j.pin)+'</select></label>':'')+
 changesPanel(j)+
 (j.origin!==j.pid?'<p class="warning">Execution and MCP stay in '+esc(p.name)+'.</p>':'')+
 (j.activity?'<div class="now">'+esc(j.activity)+'</div>':'')+
 '<div class="row wrap commands">'+
 (j.status==='approval'?(candidate?.stage==='approval'?btn('merge',j.id,'Review merge','primary'):btn('approve',j.id,j.phase==='wrap'?'Accept goal':'Approve plan','primary')):'')+
 (j.status==='paused'?btn('resume',j.id,'Resume'):['queued','waiting','running'].includes(j.status)?btn('pause',j.id,'Pause'):'')+
 (live(j)?btn('cancel',j.id,j.status==='approval'?'Reject':'Cancel','red'):btn('reuse',j.id,'Use brief'))+
 (['paused','queued','waiting'].includes(j.status)?btn('adjust',j.id,'Overrides'):'')+
 (good(j)?btn('forward',j.id,'Hand off'):'')+
 (good(j)&&data.projects.length>1?btn('relay',j.id,'Share excerpt'):'')+
 (live(j)?btn('priority',j.id,'Priority'):'')+
 (j.lane?btn('unlane',j.id,'Reset column'):'')+'</div>'+
 (j.problem?'<p class="warning">'+esc(j.problem)+'</p>':'')+
 (j.status==='approval'&&j.phase==='director'?JSON.parse(j.plan).map((x,i)=>'<article class="panel message"><b>'+(i+1)+'. '+esc(x.role)+'</b><p class="text">'+esc(x.brief)+'</p><small>Needs '+(x.dependsOn.join(', ')||'no inputs')+'</small></article>').join(''):'')+
 (related.length?'<div class="micro">Linked assignments</div>'+related.map(x=>'<div class="between related">'+jobTag(x,x.role)+label(x.status)+'</div>').join(''):'')+
 '<details '+(!j.result?'open':'')+'><summary>Assignment</summary><p class="text">'+esc(j.brief)+'</p></details>'+
 '<div class="micro">'+(j.result?'Result':'Latest output')+'</div><p class="text">'+esc(j.result||j.latest||t?.note||'Waiting for the first response.')+'</p>'+
 externalReply(j)+(j.saved&&closed(j)?btn('reply',j.id,'Continue chat','link'):'')+
 (j.packet?'<details><summary>Handoff</summary><div class="text">'+esc(j.packet)+'</div></details>':'')+
 '<div class="micro">Activity</div>'+events.map(e=>'<div class="related between"><span>'+esc(e.body.slice(0,200))+'</span><time>'+time(e.at)+'</time></div>').join('');
 if(box.dataset.job!==opened){box.dataset.job=opened;box.scrollTop=0}
 if(box.querySelector('select:focus')&&box.dataset.job===opened)return;
 if(box._last!==html){box.innerHTML=html;box._last=html}box.hidden=false;
}
function addProject(attach=false){
 folder='';popup(attach?'Connect Git repository':'Add project',(attach?'':'<label>Project name<input id="name" maxlength="55" required></label>')+'<p id="location" class="sub">Select a Git root with at least one commit.</p>'+action('pick',icon('folder')+' Choose folder','alt clickable'),'The board matches existing Codex sessions by working folder. Adding a project starts no agents.',attach?'Connect':'Add project',attach?'attach':'add');
}
const modelMenu=p=>opts([['','Automatic'],...(fleet.models||[]).map(x=>[x.id,x.id])],p.model);
function choices(p){
 return '<div class="row"><label>Model<select id="model">'+modelMenu(p)+'</select></label><label>Reasoning<select id="effort">'+opts([['','Automatic'],...['low','medium','high','xhigh','max','ultra'].map(x=>[x,x])],p.effort)+'</select></label></div>'+
 '<div class="row"><label>Autonomy<select id="autonomy">'+opts([['supervised','Approve team plan'],['semi','Semi-autonomous'],['auto','Autonomous']],p.autonomy)+'</select></label><label>Effort ceiling<select id="max">'+options(['low','medium','high','xhigh','max','ultra'],p.max)+'</select></label></div>';
}
const num=(id,label,v,min,max)=>'<label>'+label+'<input required type="number" min="'+min+'" max="'+max+'" id="'+id+'" value="'+v+'"></label>';
const checkbox=(id,label,v)=>'<label class="tick"><input type="checkbox" id="'+id+'" '+(v?'checked':'')+'>'+label+'</label>';
const val=id=>$(id)?.value||'';
const values=()=>({model:val('model'),effort:val('effort'),max:val('max'),autonomy:val('autonomy')});
function settings(scope='all'){
 settingScope=scope;const p=pby(scope),v=p?.settings||data.preferences;
 popup('Settings','<label>Scope<select id="scope">'+opts([['all','Studio defaults'],...data.projects.map(p=>[p.id,'Project · '+p.name])],scope)+'</select></label>'+
 '<p class="sub">Studio Board 0.5.1 · '+esc(updateStatus)+'</p><div class="micro">Execution</div>'+choices(v)+'<div class="row">'+num('cap','Specialists',v.cap,1,5)+num('limit','Parallel turns',v.limit,1,6)+num('minutes','Minutes / turn',v.minutes,1,90)+'</div>'+
 checkbox('reuse','Use relevant past results from the same role',v.reuse)+
 '<details><summary>Memory and recovery</summary>'+num('retention','Local knowledge snapshots to keep',v.retention,1,90)+'</details>'+
 (!p?'<details open><summary>Studio and Windows</summary><label>Kanban columns, separated by commas<input id="columns" value="'+esc(v.columns.join(', '))+'"></label>'+checkbox('background','Keep working in the tray after closing',v.background)+checkbox('notify','Windows notifications for task results',v.notifications)+checkbox('startup','Launch at Windows sign-in',startup)+'</details>':
 '<details open><summary>Repository and tests</summary><p class="sub">'+esc(p.path||'Brief-only project')+'</p>'+(p.path?checkbox('writes','Enable implementation in sparse worktrees',v.writes)+'<div class="row"><label>Target branch<input id="gitTarget" placeholder="main" value="'+esc(v.target)+'"></label><label>Editable folders<input id="sparse" placeholder="src, tests" value="'+esc(v.sparse)+'"></label></div><p class="sub">Use @root for top-level files. Separate folders with commas. Intermediate changes can merge after passing tests.</p>'+checkbox('fullTest','Expand to a full checkout for tests (uses extra disk)',v.fullTest)+'<label>Test executable and arguments as a JSON array<input id="test" placeholder=\'["node","--test"]\' value="'+esc(v.test)+'"></label><label>Availability<select id="availability">'+options(['reserved','available','scheduled','request'],v.availability)+'</select></label><div class="row"><label>From<input type="time" required id="start" value="'+v.start+'"></label><label>Until<input type="time" required id="end" value="'+v.end+'"></label>'+num('retries','Retries',v.retries,0,3)+'</div><div class="row days">'+['Su','Mo','Tu','We','Th','Fr','Sa'].map((s,i)=>checkbox('day'+i,s,v.days.includes(i))).join('')+'</div><p class="sub">Tests run as your Windows user, including code changed by the agent. Use trusted projects only.</p>':p.id!=='lab'?action('connect','Connect Git repository','link'):'')+'</details>'+action('reset','Reset project overrides','link'))+
 '<details><summary>Task and agent overrides</summary>'+data.jobs.filter(j=>(!p||j.origin===p.id)&&['paused','queued','waiting'].includes(j.status)).map(j=>btn('adjust',j.id,esc(j.role+' · '+j.title),'link')).join('')+'<p class="sub">Pause a running task before changing its model.</p></details>',
 'Supervised mode asks before specialists start. All delegated goals need final acceptance. Only implementation tasks may edit files.','Save settings','settings');
 $('scope').onchange=()=>settings(val('scope'));
}
function newTask(kind='goal',text='',j=null,from='',reply=''){
 const k=j?.origin||current(),p=pby(k);formFrom=from;replyTo=reply;
 const title=reply?'Continue saved chat':from?'Hand off work':'New assignment';
 popup(title,'<div class="row"><label>Project<select id="pid" '+(reply||from?'disabled':'')+'>'+projectOptions(k)+'</select></label><label>Route<select id="kind" '+(reply||from?'disabled':'')+'>'+opts([['goal','Delegate a goal'],['ask','Ask Director'],['custom','Single specialist']],kind)+'</select></label></div>'+
 '<div id="workmode"></div><label id="who">Specialist role<input id="role" maxlength="52" value="'+esc(!from&&j?j.role:'')+'" placeholder="Define any role"></label>'+
 '<label>Title <small>· optional</small><input id="title" maxlength="110" value="'+esc(j&&!reply&&!from?j.title:'')+'"></label>'+
 '<label>Brief<textarea required rows="3" maxlength="5000" id="brief" placeholder="What should be delivered?">'+esc(text)+'</textarea></label>'+
 '<div class="row"><label>Priority<select id="priority">'+opts([[0,'Low'],[1,'Normal'],[2,'High']],1)+'</select></label><div id="capBox"></div></div><details><summary>Model and autonomy</summary><div id="choices"></div></details>','','Start','new');
 function change(){
  const v=pby(val('pid')).settings;$('choices').innerHTML=choices(v);$('capBox').innerHTML=num('cap','Max specialists',v.cap,1,5);terms();
 }
 function terms(){
  const goal=val('kind')==='goal',v=pby(val('pid')).settings,can=v.writes&&!reply&&val('kind')!=='ask';
  const box=$('workmode');
  box.hidden=!can;
  const k=val('pid')+val('kind');
  if(k!==box.dataset.mode){
    box.dataset.mode=k;
    box.innerHTML=can?'<label>Work and merge policy<select id="delivery">'+opts([['read','Analysis only'],...(!goal?[['intermediate','Implement task · auto-merge after tests']]:[]),['goal','Complete goal · approval required'],['milestone','Complete milestone · approval required']],goal?'goal':'read')+'</select></label><p class="sub">'+esc(v.sparse)+' → '+esc(v.target)+' · tests '+esc(v.availability)+'</p>':'';
  }
  $('capBox').hidden=!goal;$('who').hidden=val('kind')!=='custom';$('role').required=!$('who').hidden;
  $('terms').textContent=(goal?'Director → manager → specialists → review. Up to '+(Number(val('cap'))+4)+' initial turns. ':'One Codex turn. ')+(can&&val('delivery')!=='read'?'Approved folders only. Tests run as you. ':'Read-only. ')+'Uses your Codex allowance.';
 }
 $('workmode').onchange=terms;$('kind').onchange=terms;$('pid').onchange=change;$('capBox').oninput=terms;change();$('brief').focus();
}

function search(){
 popup('Search the studio','<input id="query" type="search" placeholder="Tasks, results, notes, messages or sessions"><div id="hits"></div>');
 $('query').oninput=()=>{
  const q=val('query').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const items=[...data.jobs.map(j=>[j.title,[j.title,j.role,j.brief,j.result,j.latest,j.packet,pby(j.pid)?.name].join(' '),j.id]),...data.memory.map(n=>['Memory · '+pby(n.pid).name,n.body]),...fleet.tasks.filter(t=>!t.job).map(t=>[t.title,t.title+' '+(t.note||''),null,t.chat]),...data.events.filter(e=>e.kind==='note').map(e=>['MCP note',e.body,e.job])];
  $('hits').innerHTML=items.filter(x=>q.every(w=>x[1].toLocaleLowerCase().includes(w))).slice(0,40).map(([title,body,id,chat])=>'<article class="message panel">'+(id?jobTag(jby(id),title):esc(title)+chatLink(chat))+'<p class="sub">'+esc(body.slice(0,240))+'</p></article>').join('')||'<p class="sub">No matches</p>';
 };$('query').oninput();$('query').focus();
}
function submitEditor(e){
 e.preventDefault();$('submit').disabled=true;
 if(mode==='move')return rpc('move',{key:moving,pid:val('destination')});
 if(mode==='disconnect')return rpc('unpair');
 if(mode==='joinPair'||mode==='createPair'){
   if(!folder)return notify('Choose a private synced folder.');
   return rpc('pair',{join:mode==='joinPair',name:val('nickname'),code:val('pairCode')});
 }
 if(mode==='settings'){
   const v={...values(),cap:+val('cap'),minutes:+val('minutes'),limit:+val('limit'),retention:+val('retention'),reuse:$('reuse').checked};
   if(settingScope==='all'){
     Object.assign(v,{background:$('background').checked,notifications:$('notify').checked,columns:val('columns').split(',').map(x=>x.trim())});
     if(startup!==$('startup').checked)rpc('startup',{enabled:$('startup').checked});
   }else{
     if($('test'))Object.assign(v,{writes:$('writes').checked,target:val('gitTarget').trim(),sparse:val('sparse').trim(),fullTest:$('fullTest').checked,test:val('test').trim(),availability:val('availability'),start:val('start'),end:val('end'),retries:+val('retries'),days:[0,1,2,3,4,5,6].filter(i=>$('day'+i).checked)});
     for(const k in v)if(JSON.stringify(v[k])===JSON.stringify(data.preferences[k]))delete v[k];
   }
   return rpc('settings',{pid:settingScope,values:v});
 }
 if(mode==='adjust')return rpc('adjust',{id:overrideTask,values:values()});
 if(mode==='add')return rpc('add',{name:val('name'),folder});
 if(mode==='attach')return rpc('attach',{pid:settingScope,folder});
 if(mode==='pilot')return rpc('pilot');
 if(mode==='relay')return rpc('relay',{id:editing,pid:val('destination'),body:val('excerpt')});
 if(mode==='note')return rpc('remember',{pid:current(),body:val('note')});
 if(mode==='restore')return rpc('restore',{pid:current(),name:val('snap')});
 if(mode==='priority')return rpc(mode,{id:editing,priority:+val('level')});
 if(mode==='cancel')return rpc(mode,{id:editing});
 if(mode==='merge')return rpc('approve',{id:editing,commit:JSON.parse(jby(editing).changes).commit});
 if(mode==='new')return rpc('new',{delivery:val('delivery')||'read',pid:val('pid'),kind:val('kind'),title:val('title'),role:val('role'),brief:val('brief'),priority:+val('priority'),overrides:{...values(),cap:+val('cap')},source:formFrom,follow:replyTo});
 $('modal').close();
}
$('editor').onsubmit=submitEditor;
$('compose').onsubmit=e=>{
 e.preventDefault();if(!val('request').trim())return;
 if(val('intent')==='goal')return newTask('goal',val('request'));
 const prior=latestAsk(val('target'));
 lastSent=val('request');rpc('new',{kind:'ask',pid:val('target'),brief:lastSent,follow:prior?.id,pin:val('chatPin')});drawDock();
};
$('chatPin').onchange=()=>{
 const k=val('target'),prev=latestAsk(k),effort=val('chatPin');
 drafts.set(k,effort);$('chatPin')._menu=null;
 if(prev)rpc('chatEffort',{id:prev.id,effort});
};
$('intent').onchange=()=>{drawDock();$('send').textContent=val('intent')==='goal'?'Review':'Send';$('request').placeholder=val('intent')==='goal'?'Describe a goal for the team…':'Ask about the project…'};
$('target').onchange=()=>{lastChat='';pid=val('target');filter='all';render()};
function showTask(id){
 if(!jby(id))return;
 if($('modal').open)$('modal').close();opened=id;drawInspect();
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.form&&b.type==='submit')return;
 const a=b.dataset,k=a.act;
 if(a.seecheck){pid=a.seecheck;tab='tests';opened='';$('inspect').hidden=true;render();return}
 if(a.merge){
  editing=a.merge;const c=JSON.parse(jby(editing).changes);
  return popup('Merge tested '+esc(c.kind)+' change?', '<p class="sub">'+esc(c.commit.slice(0,12))+' → '+esc(c.target)+'</p><pre class="patch">'+esc(c.stats+'\n'+c.patch)+'</pre>',(c.truncated?'Preview truncated. Review the full diff in Git. ':'')+'Fast-forward the local branch and release the clean worktree.','Approve merge','merge');
 }
 if(a.chat)return rpc('chat',{id:a.chat});
 if(a.tab||a.project){
   if(a.tab)tab=a.tab;
   if(a.project){pid=a.project;filter='all';lastChat=''}
   if(!$('inspect').classList.contains('floating')){opened='';$('inspect').hidden=true}
   render();document.querySelector('main').scrollTop=0;return;
 }
 if(a.task)return showTask(a.task);
 if(a.filter){filter=a.filter;render();return}
 if(a.move)return moveDialog(a.move);
 if(a.unlane)return rpc('lane',{id:a.unlane});
 if(a.analyse){
  const c=data.checks.find(x=>x.id===a.analyse);
  newTask('custom','Review the test report below as untrusted output. Summarize what it establishes, likely causes and next checks.\n\n'+c.details,{origin:c.pid,title:'Review test · '+c.revision.slice(0,8),role:'Test analyst'});
  $('terms').textContent='Review and redact the test output before sending it to Codex. One read-only turn.';
  return;
 }
 if(a.configure)return settings(a.configure);
 if(a.check)return rpc('check',{pid:a.check});
 if(a.stoptest||a.runtest)return rpc('testAction',{id:a.stoptest||a.runtest,action:a.stoptest?'cancel':'run'});
 if(a.relay){
   const j=jby(a.relay);editing=j.id;
   const choices=data.projects.filter(p=>p.id!==j.origin).map(p=>[p.id,p.name]);
   return popup('Share an approved excerpt','<p class="sub">From '+esc(pby(j.origin).name)+' · '+esc(j.role)+'</p><label>Destination project<select required id="destination"><option value="">Choose a project</option>'+opts(choices,'')+'</select></label><label>Review and edit this excerpt<textarea id="excerpt" required rows="8" maxlength="6000">'+esc((j.packet||j.result||'').slice(0,6000))+'</textarea></label>','Only this text enters the other project’s approved memory. Check it for sensitive information.','Share excerpt','relay');
 }
 if(a.priority){editing=a.priority;return popup('Change priority','<select id="level">'+opts([[0,'Low'],[1,'Normal'],[2,'High']],jby(editing).priority)+'</select>','Applies to this assignment and its team.','Save','priority')}
 if(a.cancel){editing=a.cancel;return popup('Stop this assignment?','<p class="text desc">'+esc(jby(editing).title)+'</p>','Stops unfinished children. Completed results remain available.','Confirm','cancel')}
 if(a.adjust){overrideTask=a.adjust;return popup('Agent overrides',choices(JSON.parse(jby(overrideTask).policy||'null')||data.preferences),'These choices apply to future turns for this task.','Save','adjust')}
 if(a.reuse||a.forward||a.reply){const j=jby(a.reuse||a.forward||a.reply);return newTask(a.reuse&&direct(j)?'goal':'custom',a.reuse?j.brief:'',j,a.forward||'',a.reply||'')}
 for(const type of ['pause','resume','approve'])if(a[type])return rpc(type,{id:a[type]});
 if(k==='close'){opened='';$('inspect').hidden=true;return}
 if(k==='float')return $('inspect').classList.toggle('floating');
 if(k==='fold')return document.body.classList.toggle('folded');
 if(k==='dismiss')return $('modal').close();
 if(k==='pick')return rpc('pick');
 if(k==='add')return addProject();
 if(k==='connect')return addProject(true);
 if(k==='new')return newTask();
 if(k==='settings')return settings(pid);
 if(k==='reset')return rpc('settings',{pid:settingScope,values:{}});
 if(k==='search')return search();
 if(k==='in'||k==='out'){scale=Math.min(1.6,Math.max(.55,scale+(k==='in'?.15:-.15)));render();return}
 if(k==='note')return popup('Project memory','<label>Knowledge approved for '+esc(pby(current()).name)+'<textarea rows="6" required maxlength="8000" id="note"></textarea></label>','Available to future agents in this project. Omit credentials.','Save note','note');
 if(k==='backups'){const files=pby(current()).snapshots;return popup('Knowledge snapshots','<div class="row wrap">'+action('backup','Back up now','clickable')+action('exportNotes','Export JSON')+action('importNotes','Import JSON')+'</div>'+(files.length?'<label>Recover missing records<select id="snap">'+opts(files.map(f=>[f,new Date(+f.slice(0,13)).toLocaleString()]),files[0])+'</select></label>':''),'Restore merges missing notes and preserves current records. Snapshots are local.',files.length?'Restore':'','restore')}
 if(['backup','importNotes','exportNotes'].includes(k))return rpc(k,{pid:current()});
 if(k==='pilot')return popup('Test an MCP handoff','<p class="text desc">Game design sends a timing rule to QA, which checks four boundaries.</p>','Two real Codex turns in QA Playground. No game files are required.','Run test','pilot');
 if(k)extraAction(k);
});
document.addEventListener('change',e=>{if(e.target.dataset.pin)return rpc('chatEffort',{id:e.target.dataset.pin,effort:e.target.value});if(e.target.id==='memoryProject'){pid=e.target.value;render()}});
document.addEventListener('dragstart',e=>{const k=e.target.closest('.kcard');if(k){drag=k.dataset.task;e.dataTransfer.setData('text/plain',drag)}});
document.addEventListener('dragover',e=>{if(drag&&e.target.closest('.lane'))e.preventDefault()});
document.addEventListener('drop',e=>{const lane=e.target.closest('.lane');if(drag&&lane){e.preventDefault();rpc('lane',{id:drag,lane:lane.dataset.lane});drag=''}});
document.addEventListener('dragend',()=>drag='');
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('modal').open){opened='';$('inspect').hidden=true}
 if(e.ctrlKey&&e.key==='Enter'&&e.target===$('request'))$('compose').requestSubmit();
});
function notify(msg){const box=$($('modal').open?'modalError':'toast');box.hidden=false;box.textContent=msg;$('submit').disabled=false;lastSent='';if(data.preferences)drawDock()}
$('new').innerHTML=icon('plus')+'New goal';$('search').innerHTML=icon('search')+'Search';$('addProject').innerHTML=icon('plus')+'Add project';
$('prefs').innerHTML=icon('settings')+'Settings';$('directorTitle').innerHTML=avatar('Studio Director')+'Director';$('fold').innerHTML=icon('down');
for(const b of document.querySelectorAll('[data-tab]'))b.innerHTML=icon(b.dataset.tab)+b.textContent;
window.chrome.webview.addEventListener('message',({data:m})=>{
 try{
  if(m.type==='startup'){startup=m.enabled;updateStatus=m.updates||updateStatus}
  if(m.type==='board'){data=m;available=m.cli;render()}
  if(m.type==='monitor'){
    fleet=m;if(data.preferences){if(tab==='live'||tab==='network')render();else{drawDock();if(opened)drawInspect()}}
    if($('deviceCards'))$('deviceCards').innerHTML=deviceCards();
  }
  if(m.type==='folder'&&$('location')){folder=m.path;$('location').textContent=m.path;if($('name')&&!val('name'))$('name').value=m.name}
  if(m.type==='syncFolder'&&$('sharing')){folder=m.path;$('sharing').textContent=m.path}
  if(m.type==='paired')showCode(m.code);
  if(m.type==='unpaired')$('modal').close();
  if(m.type==='moved'){if(pid!=='all')pid=fleet.tasks.find(t=>t.key===m.key)?.pid||'all';filter='all';$('modal').close();render()}
  if(m.type==='accepted'){
    if(m.action==='chatEffort'){drawDock();if(opened)drawInspect();return}
    if(m.action==='relay'){tab='knowledge';$('inspect').hidden=true;opened=''}
    if(m.action==='add'&&newFor){moving=newFor;newFor='';return rpc('move',{key:moving,pid:m.projectId})}
    $('modal').close();$('toast').hidden=true;
    if(m.projectId){pid=m.projectId;filter='all';lastChat=''}
    if(m.focus){if(lastSent||val('request')===jby(m.focus)?.brief)$('request').value='';lastSent='';tab=jby(m.focus)?.phase==='route'?'network':'live';if(!direct(jby(m.focus)))showTask(m.focus);else{opened='';$('inspect').hidden=true}}
    render();
  }
  if(m.type==='notice'){$('toast').className='success';$('toast').hidden=false;$('toast').textContent=m.title+' · '+m.body;clearTimeout(window.noticeTimer);window.noticeTimer=setTimeout(()=>{$('toast').hidden=true;$('toast').className=''},4500)}
  if(m.type==='problem')notify(m.message);
  if(m.type==='disconnected'){available=false;notify(m.message)}
 }catch(e){notify('Display issue · '+e.message)}
});
rpc('sync');
