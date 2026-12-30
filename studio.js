let unfilteredFleet=fleet;
let updateStatus='Checking signed releases';
let opened='',startup=false,drag='',settingScope='',lastSent='',lastChat='',autoFocus=false,overrideTask='',editing='',formFrom='',replyTo='';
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
const direct=j=>j.bridge==='goalReview'||['route','wrap','ask'].includes(j.phase);
const waiting=j=>!j.superseded&&(j.canRecover&&j.bridge==='queued'||['approval','review','failed','paused','interrupted'].includes(j.status)||j.wait?.who==='you'&&!j.wait.ids);
const empty=(title,msg)=>'<div class="panel help"><h2>'+title+'</h2><p>'+msg+'</p></div>';
const chosen=()=>data.projects.filter(p=>pid==='all'||p.id===pid);
let archivedView=false,steering=null,pendingSteer=null,dockPid='',hints=[],steerTarget=null;
const uploads=StudioUI.filePicker({esc,notify});
const dockFiles=pid=>'dock:'+pid,taskFiles=id=>'task:'+id;
let dialogDock='',goalRecovery=null,goalSource=null;
const reviewSaved=j=>btn('review-goal',j.id,'Review saved goal','primary');
function goalLink(j){
 const goal=StudioUI.readGoal(j);
 if(!goal||j.archived)return '';
 const unknown=goal.criteria.filter(c=>c.outcome==='unknown').length;
 return btn('goal-checks',j.id,'Goal checks · '+goal.criteria.length+(unknown?' · '+unknown+' unknown':''),'link goalLink');
}
$('modal').addEventListener('close',()=>{uploads.clear('dialog');dialogDock='';goalRecovery=null;goalSource=null});
const draftTexts=new Map();
const retryTargets=new Map(),sharedChoices=new Map();
const historyByThread=new Map();
let historyThread='',historyAt=0;
function refreshChat(force=false){
 const j=latestAsk(dockPid);
 if(!j||document.hidden)return;
 if(!force&&historyThread===j.thread&&Date.now()-historyAt<4800)return;
 historyThread=j.thread;historyAt=Date.now();
 rpc('chatHistory',{id:j.id,pid:j.origin,thread:j.thread});
}
window.addEventListener('focus',()=>refreshChat(true));
setInterval(()=>refreshChat(),5000);
function desktopRow(t){
 const state=({completed:'',failed:'Failed',interrupted:'Interrupted',inProgress:'Responding…'})[t.status]||'';
 return '<div class="question">'+esc(t.brief)+'</div><article><div class="between"><strong>ChatGPT</strong><small>'+esc(state||time(t.created))+'</small></div>'+answer(t.result)+'</article>';
}
function waitInfo(j){
 const w=j.wait;
 return w?'<div class="message"><strong>Waiting for '+esc(w.who)+'</strong><p>'+esc(w.detail)+'</p>'+
  (j.bridge==='goalReview'?reviewSaved(j):'')+
  (j.status==='waiting'&&j.retryAt&&j.canHandoff?btn('handoff',j.id,'Send via Desktop…','link'):'')+
  (j.status==='waiting'&&j.retryAt?btn('retry-writer',j.id,'Retry now','link')+btn('cancel-writer',j.id,'Cancel request','link'):'')+
  (w.ids||[]).map(id=>jobTag(jby(id),jby(id).role)).join(' ')+'</div>':'';
}
const desktopPending=j=>['sending','queued','responding'].includes(j?.bridge);
const recoverButton=j=>j?.canRecover?btn('recover-goal',j.id,'Recover &amp; delegate','primary'):'';
function pendingMessage(project){
 const thread=latestAsk(project)?.thread||pby(project)?.directorThread;
 return thread&&data.jobs.find(j=>j.origin===project&&j.thread===thread&&!j.archived&&j.phase==='ask'&&desktopPending(j));
}
const latestAsk=k=>{
 const override=jby(retryTargets.get(k));
 if(override?.origin===k&&override.saved&&override.thread&&!override.archived)return override;
 const main=pby(k)?.directorThread;
 if(main)return data.jobs.find(j=>!j.archived&&direct(j)&&j.origin===k&&j.thread===main&&j.saved);
 return data.jobs.find(j=>!j.archived&&j.phase==='ask'&&j.origin===k&&j.saved&&j.thread&&(good(j)||j.follow&&closed(j)));
};
// A waiting team may need an approval for hours. Never route an ordinary question to it.
const runningAsk=k=>{
 if(retryTargets.has(k))return null;
 const main=pby(k)?.directorThread;
 const matches=j=>!j.archived&&direct(j)&&j.origin===k&&(!main||!j.thread||main===j.thread)&&!desktopPending(j);
 return data.jobs.find(j=>matches(j)&&j.status==='running')||
  data.jobs.find(j=>matches(j)&&j.status==='queued'&&!j.changes);
};
const recoveryNote=j=>desktopPending(j)||j.bridge==='done'?'<p class="recovered">Same chat · '+(j.bridge==='done'?'Answered in ChatGPT':'ChatGPT queue')+'</p>':'';
const withdrawButton=j=>j.bridge==='queued'?btn('withdraw',j.id,'Withdraw from queue','link'):'';
const shareLabel=j=>'<label class="shareChat"><input id="taskShare" type="checkbox" '+((sharedChoices.get(j.thread)??(j.phase==='ask'||j.bridge==='done'))?'checked':'')+'>Use ChatGPT’s settings and permissions if locked</label>';
function problemText(j){
 if(j.follow&&j.status==='failed'&&j.problem==='Codex did not finish. Check Codex CLI access and your connection.'&&!data.events.some(e=>e.job===j.id&&e.kind==='turn')&&data.events.some(e=>e.job===j.id&&e.kind==='start')){
  return 'This older message failed before the chat opened. You can edit it and try again.';
 }
 return j.problem;
}
const latestDirect=k=>data.jobs.find(j=>!j.archived&&direct(j)&&j.origin===k);
const writerBlocked=j=>!!j&&/Another app owns this chat/.test(j.problem||'');
function archiveButton(j){
 return live(j)?'':btn(j.archived?'restorejob':'archive',j.id,j.archived?'Restore':'Archive','link smallAction');
}
function steerHistory(j){
 const events=eventsByJob.get(j.id)||[];
 const receipt=events.find(e=>['guidanceReceived','guidanceForwarded'].includes(e.kind));
 return events.filter(e=>['steer','guidance'].includes(e.kind)).reverse().map(e=>{
  const label=e.kind==='steer'?'Steered':receipt&&receipt.seq>e.seq?(receipt.kind==='guidanceForwarded'?'Forwarded to manager':'Delivered to agent'):
   j.bridge==='replaced'?'Moved to goal review':j.retryAt||j.bridge==='goalReview'?'Saved locally · not sent':desktopPending(j)?'Waiting for Desktop receipt':'Saved for next turn';
  return '<div class="question correction"><small>'+label+' · '+time(e.at)+'</small>'+esc(e.body)+'</div>';
 }).join('');
}
function proposals(j){
 if(!j||j.archived||StudioUI.autonomyLevel(pby(j.origin)?.settings?.autonomy)>=4)return [];
 if(j.status==='running')return ['Focus on the highest priority issue first.','Show me what you have verified so far.'];
 if(!good(j))return [];
 if(j.suggestions)try{return JSON.parse(j.suggestions)}catch{}
 const text=j.result||'';
 if(/test|fail|bug|error/i.test(text))return ['What caused the issue?','How can we verify the fix?'];
 if(/approv|plan|option|recommend/i.test(text))return ['Which option do you recommend and why?','What are the main risks?','Break this down into smaller tasks.'];
 return ['What should we do next?','Explain the trade-offs.'];
}
$('suggested').insertAdjacentHTML('beforebegin','<button type="button" class="link" id="previewChecks" hidden>Review goal checks</button>');
$('previewChecks').onclick=()=>{
 if($('send').disabled)return;
 const message=uploads.fields('request');
 if(!message)return;
 if(StudioUI.goalCommand(message.body)!==null)reviewCommand(dockPid,message,'dock');
 else{
  newTask('goal',message.body);
  dialogDock=dockPid;
  uploads.set('dialog',message.files.slice());
 }
 $('goalPreview').open=true;
};
function drawHints(){
 const input=$('request').value.trimStart().toLowerCase();
 $('previewChecks').hidden=!pby(dockPid)?.runtime?.enabled||runningAsk(dockPid)||val('intent')==='desktop'||
  (val('intent')!=='goal'&&StudioUI.goalCommand(input)===null);
 const list=$('intent').value==='ask'?proposals(runningAsk(dockPid)||latestDirect(dockPid)):[];
 hints=list.filter(x=>x.toLowerCase().startsWith(input)&&x.length>input.length);
 const html=hints.slice(0,3).map((x,i)=>'<button type="button" title="'+esc(x)+'" data-hint="'+i+'">'+esc(x)+(input&&i===0?' <kbd>Tab</kbd>':'')+'</button>').join('');
 if($('suggested').innerHTML!==html)$('suggested').innerHTML=html;
}
function fillReply(text){
 if(!text)return;
 const el=$('request');el.value=text;el.focus();el.setSelectionRange(text.length,text.length);
 el.dispatchEvent(new Event('input'));
}
function updateIntent(){
 const project=val('target'),mode=val('intent'),running=!['fresh','desktop'].includes(mode)?runningAsk(project):null;
 const prior=latestAsk(project);
 const pending=['desktop','ask'].includes(mode)&&pendingMessage(project);
 const deliveryLabel=({queued:'Queued',sending:'Checking',responding:'Responding'})[pending?.bridge];
 const deliveryText=pending?.bridge==='queued'?'Desktop has not started this message. Recover it to review in Delegate.':pending?.bridge==='sending'?'Checking Desktop delivery. Your message is saved.':'Desktop is working on this message.';
 const panel=$('deliveryActions');
 const actions=pending?recoverButton(pending)+withdrawButton(pending):'';
 panel.hidden=!actions;
 if(panel.dataset.actions!==actions){panel.innerHTML=actions;panel.dataset.actions=actions}
 const share=$('shareChat');
 const full=val('chatAccess')==='full'||val('chatDelivery')==='full',guarded=[val('chatAccess'),val('chatDelivery')].includes('guarded'),edit=val('chatAccess')==='edit',local=full||guarded||edit||val('chatAccess')==='chat';
 const review=mode==='ask'&&!running&&data.jobs.find(j=>j.origin===project&&j.phase==='ask'&&j.changes&&['approval','waiting'].includes(j.status));
 $('shareRow').hidden=local||!!pending||mode!=='ask'||!!running||!prior;
 if(prior&&share.dataset.chat!==prior.thread){share.dataset.chat=prior.thread;share.checked=sharedChoices.get(prior.thread)??true}
 const shared=!$('shareRow').hidden&&share.checked;
 const external=mode==='ask'&&prior&&fleet.tasks.find(t=>t.chat===prior.thread&&t.external&&t.status==='running');
 const blocked=mode==='ask'&&!running&&prior&&(writerBlocked(prior)||external);
 const changed=steerTarget&&mode!=='fresh'&&(!running||running.id!==steerTarget.id||steerTarget.turnId&&running.turnId!==steerTarget.turnId);
 const message=review?(review.status==='approval'?'Review the pending edits before continuing.':'Checking the proposed edits.'):pending?deliveryText:changed?'Turn ended. Review your draft before sending.':running?(running.status==='running'?'Steering · ':'Queue for next turn · ')+running.title.slice(0,42):full?(pby(project)?.runtime?.enabled?'Autonomous · Unrestricted files and network · No command approvals':'Project edits · Shell network off'):guarded?'Routine edits merge after checks. Flagged changes need your approval.':edit?'Edits stay in a worktree until you approve. Tests run as you.':local?'Conversation history only · ChatGPT fallback off.':shared?'Same chat · Uses ChatGPT’s settings and permissions if busy.':blocked?'Chat in use. Enable ChatGPT below to queue a reply here.':mode==='fresh'?'Replaces the main Director chat. Previous work stays in History.':mode==='goal'?'Your Director will brief the project team.':prior?'Continuing the Director chat':'Starting a Director chat';
 const bar=$('routing');bar.textContent=message;bar.classList.toggle('steering',!!running);
 $('send').textContent=changed?'Review':running?(running.status==='running'?'Steer':'Queue'):mode==='goal'?(pby(project)?.runtime?.enabled?'Delegate':'Review goal'):pending?deliveryLabel:shared?'Send':blocked?'Retry':'Send';
 $('request').placeholder=running?'Add guidance to this turn…':mode==='goal'?'Describe a goal for the team…':mode==='fresh'?'Start a new conversation…':'Ask about the project…';
 $('send').disabled=!!changingAccess||!!review||!!pending||!available||(!running&&!fleet.models?.length)||!!lastSent||!!pendingSteer||!!pendingReply;
 $('request').readOnly=!!lastSent||!!pendingSteer;
 $('intent').disabled=$('target').disabled=!!lastSent||!!pendingSteer;
 composeLabels(mode==='goal',running);
 const disabled=!prior||val('chatAccess')==='chat'||pby(project)?.directorAccess==='chat';
 $('intent').querySelector('[value="desktop"]').disabled=disabled;
 if(mode==='desktop'){
  $('accessButton').hidden=$('modelButton').hidden=true;
  bar.textContent=disabled?'Select a saved Director chat with Desktop sharing available.':pending?deliveryText:'Same chat · Uses Desktop’s model, tools and permissions. Use Delegate for Studio Board project work.';
  $('send').disabled=disabled||!!pending||!!lastSent||!!pendingReply||!!pendingSteer||!!changingAccess||!available;
  $('request').placeholder='Message this Director in Desktop…';
  $('send').textContent=pending?deliveryLabel:'Queue in Desktop';
 }
 drawHints();
}
$('shareChat').onchange=()=>{
 const el=$('shareChat');sharedChoices.set(el.dataset.chat,el.checked);
 if($('taskShare')&&jby(opened)?.thread===el.dataset.chat)$('taskShare').checked=el.checked;
 updateIntent();
};
$('request').oninput=()=>{
 const running=runningAsk(dockPid);
 if(!$('request').value.trim()){steerTarget=null;if(retryTargets.delete(dockPid))drawDock()}
 else if(!steerTarget&&running&&!['fresh','desktop'].includes(val('intent')))steerTarget={id:running.id,turnId:running.turnId};
 drawHints();
};
$('request').onkeydown=e=>{
 if(e.key==='Tab'&&!e.shiftKey&&!e.isComposing&&hints.length&&$('request').value.trim()&&$('request').selectionStart===$('request').value.length){e.preventDefault();fillReply(hints[0])}
};
const drafts=new Map(),askDrafts=new Map(),followDrafts=new Map();
function effortOptions(model,selected){
 const catalog=fleet.models||[];
 const m=model?catalog.find(x=>x.id===model):catalog.find(x=>x.default)||catalog[0];
 return opts([['','Default'],...(m?.efforts||[]).map(x=>[x,x])],selected);
}
const accessNames={guarded:'Review risky changes',full:'Full access',chat:'Chat only',read:'Read files',edit:'Edit with approval',goal:'Edit with approval',milestone:'Milestone approval'};
function modelCatalogEntry(){
 const models=fleet.models||[];
 return val('chatModel')?models.find(m=>m.id===val('chatModel')):models.find(m=>m.default)||models[0];
}
function modelSlider(selected){
 const m=modelCatalogEntry(),levels=m?.efforts||[];
 const value=levels.includes(selected)?selected:'';
 $('chatEffort').value=value;
 const current=value||m?.effort||levels[0];
 const at=Math.max(0,levels.indexOf(current));
 $('effortScale').innerHTML=levels.length?'<label class="budget"><span class="between">Reasoning <output id="effortLabel"></output></span>'+
 '<input id="effortSlider" aria-label="Reasoning effort" type="range" min="0" step="1" max="'+(levels.length-1)+'" value="'+at+'" '+(levels.length===1?'disabled':'')+'>'+
 '<span class="between"><span>'+esc(levels[0])+'</span><span>'+esc(levels.at(-1))+'</span></span></label>':'<p class="finePrint">Uses the model default.</p>';
 if(!levels.length)return;
 const slider=$('effortSlider');
 function labelLevel(){
  const text=val('chatEffort')||'Default · '+current;
  $('effortLabel').textContent=text;slider.setAttribute('aria-valuetext',text);
 }
 slider.oninput=()=>{
  $('chatEffort').value=levels[Number(slider.value)];labelLevel();
  askDrafts.set(dockPid,askValues('chat'));updateIntent();
 };
 labelLevel();
}
function baseline(p,goal=false){
 const level=p.fullAccess?'full':p.directorAccess||p.settings.askAccess||'read';
 if(level==='full')return p.fullAccess?'full':'read';
 if(['edit','milestone','guarded'].includes(level)&&editBlocker(p))return 'read';
 return goal&&level==='edit'?'goal':!goal&&level==='milestone'?'edit':level;
}
function composeChoices(p,goal){
 const popup=$('requestBudget'),v=askDrafts.get(p.id)||p.settings;
 popup.innerHTML=goal?'<strong class="popTitle">Delegate</strong>'+budgetLine('chatBudget',drafts.get(p.id)??p.settings.budget):
 '<label class="popTitle" for="chatModel">Model</label><select id="chatModel">'+modelMenu({model:v.askModel||''})+'</select><input type="hidden" id="chatEffort"><div id="effortScale"></div>';
 const id=goal?'chatDelivery':'chatAccess',choice=baseline(p,goal);
 const blocked=editBlocker(p);
 const value=p.fullAccess?'full':choice!=='full'&&(!blocked||['read','chat'].includes(choice))&&choice||'read';
 const items=[['chat','Use the conversation or brief only.'],['read','Inspect files without changing them.'],[goal?'goal':'edit',blocked?'Set up edits for this project…':'Review the diff before each merge.']];
 items.push(['guarded',blocked?'Set up checks for this chat…':'Merge routine edits after checks. Hold large or sensitive changes for your review.']);
 if(goal&&!blocked)items.push(['milestone','Review milestone changes before merge.']);
 if(p.runtime?.enabled)items.splice(0,items.length,['full','Every role has Codex host access. Shell network is on.']);
 else if(p.id!=='lab')items.push(['full',(p.path?'':'Choose a Git folder. ')+'Edit this project and run commands directly. Saved for this Director chat.']);
 $('accessPop').innerHTML='<strong class="popTitle">Permissions</strong><input type="hidden" id="'+id+'" value="'+esc(value)+'">'+
 items.map(([key,description])=>'<button type="button" data-permission="'+key+'"><span>'+(p.runtime?.enabled?'Autonomous':accessNames[key])+'<small>'+esc(description)+'</small></span><b class="checkMark" aria-hidden="true"></b></button>').join('')+
 (p.id!=='lab'?btn('agentaccess',p.id,icon('shield',14)+' Agent access','link'):'')+
 (p.runtime?.enabled?'':p.fullAccess?'<p class="finePrint">Changing access stops unfinished Full access tasks. Edits already made stay on disk.</p>':blocked?'<p class="finePrint">Edit with approval · '+esc(blocked)+'</p>':btn('configure',p.id,icon('settings',14)+' Project access settings'));
 if(!goal)modelSlider(v.askEffort);
}
function composeLabels(goal,running){
 const key=val(goal?'chatDelivery':'chatAccess')||'read';
 const title=goal?budgetNames[Number(val('chatBudget')||3)]:[val('chatModel')||'Auto',val('chatEffort')].filter(Boolean).join(' · ');
 for(const [id,name,symbol] of [['accessButton',key==='full'&&pby(dockPid)?.runtime?.enabled?'Autonomous':accessNames[key],'shield'],['modelButton',title,'settings']]){
  const el=$(id);el.hidden=!!running&&!(id==='accessButton'&&key==='full');el.disabled=!!lastSent||!!pendingSteer||!!changingAccess;
  if(id==='accessButton')el.classList.toggle('fullEnabled',key==='full');
  if(el.title!==name){
   el.title=name;el.setAttribute('aria-label',(id==='accessButton'?'Permissions, ':'Model and reasoning, ')+name);
   el.innerHTML=icon(symbol,14)+'<span>'+esc(name)+'</span>'+icon('down',12);
  }
 }
 for(const b of $('accessPop').querySelectorAll('[data-permission]')){
  const checked=b.dataset.permission===key;
  b.setAttribute('aria-pressed',String(checked));b.querySelector('b').textContent=checked?'✓':'';
 }
}
function positionPop(pop,button){
 const rect=button.getBoundingClientRect();
 pop.style.left=Math.max(8,Math.min(innerWidth-pop.offsetWidth-8,rect.left))+'px';
 pop.style.top=Math.max(8,rect.top-pop.offsetHeight-8)+'px';
}
for(const [id,anchor] of [['requestBudget','modelButton'],['accessPop','accessButton']]){
 const el=$(id);
 el.addEventListener('toggle',()=>{if(el.matches(':popover-open'))positionPop(el,$(anchor))});
 new ResizeObserver(()=>{if(el.matches(':popover-open'))positionPop(el,$(anchor))}).observe(el);
 window.addEventListener('resize',()=>{if(el.matches(':popover-open'))positionPop(el,$(anchor))});
}
let changingAccess=null;
function saveAccess(id,choice,source){
 const p=pby(id),enabled=choice==='full';
 if(!p||!!p.fullAccess===enabled||changingAccess)return;
 changingAccess={id,choice,source,goal:val('intent')==='goal'};
 updateIntent();
 if(enabled&&!p.path)return rpc('pickProjectAccess',{pid:id});
 rpc('projectAccess',{pid:id,enabled,folder:p.path,level:choice==='intermediate'?'read':choice});
}
function accessSaved(m){
 const change=changingAccess;if(!change||change.id!==m.pid)return;
 changingAccess=null;
 if(m.error){delete $('requestBudget').dataset.key;render();return notify(m.error)}
 const {goal,choice,source}=change;
 if(!m.enabled){
  
  const v=askDrafts.get(m.pid);
  if(v)askDrafts.set(m.pid,{...v,askAccess:'read'});
 }
 delete $('requestBudget').dataset.key;drawDock();
 if(source==='dock'&&dockPid===m.pid&&goal===(val('intent')==='goal'))selectPermission(choice,true);
 if(source==='task'&&$('taskAccess')&&jby(opened)?.origin===m.pid){
  $('taskAccess').value=choice;
  askDrafts.set('task:'+opened,askValues('task'));
 }
 if(source==='form'&&val('pid')===m.pid&&mode==='new'){
  const el=$('formAccess')||$('delivery');
  if(el)el.value=choice;
 }
 if(opened)drawInspect();
}
function selectPermission(value,confirmed=false){
 const goal=val('intent')==='goal';
 if(!!pby(dockPid).fullAccess!==(value==='full'))return saveAccess(dockPid,value,'dock');
 const p=pby(dockPid);
 if(!confirmed&&value!=='full'){
  p.directorAccess=value==='goal'?'edit':value;
  rpc('directorAccess',{pid:p.id,thread:p.directorThread||null,level:value});
 }
 $(goal?'chatDelivery':'chatAccess').value=value;
 if(!goal)askDrafts.set(dockPid,askValues('chat'));
 updateIntent();
}
$('accessPop').onclick=e=>{
 const b=e.target.closest('[data-permission]');if(!b)return;
 const choice=b.dataset.permission;
 $('accessPop').hidePopover();
 if(!['read','chat','full'].includes(choice)&&editBlocker(pby(dockPid)))return startSetup(dockPid,'dock',choice);
 selectPermission(choice);$('request').focus();
};

let editSetup=null,setupSequence=0;
function startSetup(id,source,choice){
 const p=pby(id);if(!p)return;
 if($('accessPop').matches(':popover-open'))$('accessPop').hidePopover();
 editSetup={id,source,choice,goal:val('intent')==='goal',task:opened};
 $('setupTitle').textContent='Set up edits · '+p.name;
 $('setupFields').hidden=true;$('setupSave').disabled=true;
 $('setupPath').textContent=p.path||'Choose a local Git repository with at least one commit.';
 $('setupPick').hidden=!!p.path||id==='lab';
 $('setupError').textContent=id==='lab'?'QA Playground is for practice. Select your project in the composer first.':'';
 $('accessSetup').showModal();
 if(p.path)inspectAccess(p.path);
}
function inspectAccess(path){
 $('setupPath').textContent=path;$('setupFields').hidden=true;$('setupSave').disabled=true;
 $('setupError').textContent='Checking the repository…';
 editSetup.request=++setupSequence;
 rpc('accessSetup',{pid:editSetup.id,request:editSetup.request,folder:path});
}
function checkDetails(){
 const git=val('setupCheck')==='git';
 $('setupCheckInfo').textContent=git?'Git checks the commit for whitespace errors and conflict markers. It does not run the project or verify gameplay.':
 'Runs your configured command as your Windows user. Only enable it for a trusted project. '+editSetup.existing;
}
$('setupCheck').onchange=checkDetails;
$('setupPick').onclick=()=>rpc('pick');
$('setupCancel').onclick=()=>$('accessSetup').close();
$('accessSetup').onclose=()=>{editSetup=null};
$('setupForm').onsubmit=e=>{
 e.preventDefault();
 if(!editSetup||$('setupSave').disabled)return;
 $('setupSave').disabled=true;$('setupError').textContent='Checking your settings…';
 const {id,path,branch,existing}=editSetup;
 editSetup.request=++setupSequence;
 rpc('accessSetup',{pid:id,request:editSetup.request,folder:path,branch,existing,save:true,sparse:val('setupScope'),check:val('setupCheck')});
};
function onAccessSetup(m){
 if(!editSetup||!$('accessSetup').open||m.pid!==editSetup.id||m.request!==editSetup.request)return;
 $('setupError').textContent=m.error||'';
 if(m.error){$('setupSave').disabled=$('setupFields').hidden;return}
 if(m.saved){
  const {source,goal,task,choice}=editSetup;
  $('accessSetup').close();
  if(source!=='dock'&&pby(m.pid)?.fullAccess)saveAccess(m.pid,source==='task'||val('kind')==='ask'?'edit':'goal',source);
  if(source==='dock'&&dockPid===m.pid&&goal===(val('intent')==='goal')){
   selectPermission(choice|| (goal?'goal':'edit'));$('request').focus();
  }else if(source==='task'&&task===opened&&$('taskAccess')){
   $('taskAccess').innerHTML=accessOptions(pby(m.pid),'edit');
   $('taskAccess').dispatchEvent(new Event('change',{bubbles:true}));
  }else if(source==='form'&&val('pid')===m.pid&&$('modal').open){
   if($('formAccess'))$('formAccess').innerHTML=accessOptions(pby(m.pid),'edit');
   else if($('delivery'))$('workmode').innerHTML=accessMenu('delivery',pby(m.pid),'goal',val('kind')==='custom');
   $('fields').querySelectorAll('.accessHint').forEach(el=>el.remove());
   $('choices').dispatchEvent(new Event('change'));
  }
  return;
 }
 Object.assign(editSetup,{path:m.path,branch:m.branch,existing:m.existing});
 $('setupPath').textContent=m.path;$('setupBranch').textContent=m.branch;
 $('setupScope').value=m.sparse;
 $('setupCheck').innerHTML=opts([...(m.existing?[['existing','Keep project test command']]:[]),['git','Basic Git check']],m.existing?'existing':'git');
 checkDetails();$('setupFields').hidden=false;$('setupSave').disabled=false;
}

function editBlocker(p){
 const v=p.settings;
 if(!p.path)return 'Connect a Git repository to edit files.';
 if(!v.writes)return 'Worktree edits are disabled for this project.';
 if(!v.target||!v.sparse||!v.test)return 'Set a target branch, editable folders and a test command.';
 if(v.availability==='reserved')return 'Tests are reserved. Select Available, Scheduled or Request.';
 return '';
}
function accessHint(p){
 const reason=editBlocker(p);
 return reason?'<small class="accessHint">'+esc(reason)+' '+btn('configure',p.id,'Set up edits…','link')+'</small>':'';
}
function accessOptions(p,selected,team=false){
 if(p.runtime?.enabled)return opts([['full','Autonomous · Files and network']],'full');
 const disabled=editBlocker(p);
 selected=p.fullAccess?'full':selected==='full'?'read':selected;
 return opts([['chat','Chat only'],['read','Read files'],...(p.id!=='lab'?[['full','Full access · direct project edits']]:[])],selected)+
 (disabled?'<option value="setup">Set up edits…</option>':
 opts([...(team?[['goal','Edit with approval'],['milestone','Edit with approval · milestone']]:[['edit','Edit with approval']]),['guarded','Review risky changes']],selected));
}
function askControls(prefix,v,p=null,modelOnly=false){
 const id=v.askModel||'';
 const options=p?accessOptions(p,v.askAccess||'read'):opts([['chat','Chat only'],['read','Read files']],v.askAccess||'read');
 return '<div class="askChoices" data-ask="'+prefix+'"><label>Model<select id="'+prefix+'Model">'+modelMenu({model:id})+'</select></label>'+
 '<label>Reasoning<select id="'+prefix+'Effort">'+effortOptions(id,v.askEffort)+'</select></label>'+
 (modelOnly?'':'<label>Access<select id="'+prefix+'Access">'+options+'</select></label>')+'</div>'+(p&&!p.runtime?.enabled?accessHint(p):'');
}
const askValues=prefix=>({askModel:val(prefix+'Model'),askEffort:val(prefix+'Effort'),askAccess:val(prefix+'Access')||'read'});
const askOverrides=prefix=>({...askValues(prefix),askAccess:val(prefix+'Access')==='chat'?'chat':'read'});
const askDelivery=prefix=>val(prefix+'Access')==='guarded'?'guarded':val(prefix+'Access')==='full'?'full':val(prefix+'Access')==='edit'?'goal':'read';
function accessMenu(id,p,selected='read',single=false){
 if(p.runtime?.enabled)return '<label>Access<select id="'+id+'">'+accessOptions(p)+'</select></label>';
 const choices=single?opts([['read','Read files'],...(p.id!=='lab'?[['full','Full access · saved for project']]:[]),...(editBlocker(p)?[]:[['intermediate','Edit task · auto-merge after tests'],['goal','Edit with approval'],['milestone','Edit with approval · milestone']])],p.fullAccess?'full':selected):accessOptions(p,selected,true);
 return '<label class="accessChoice">Access<select id="'+id+'">'+choices+'</select></label>'+accessHint(p);
}
document.addEventListener('change',e=>{
 const el=e.target,prefix=el.closest('[data-ask]')?.dataset.ask;
 if(el.value==='setup'&&['formAccess','taskAccess','delivery'].includes(el.id)){
  if(el.id==='taskAccess'){
   el.value=(askDrafts.get('task:'+opened)?.askAccess||pby(jby(opened).origin).settings.askAccess)==='chat'?'chat':'read';
   return startSetup(jby(opened).origin,'task');
  }
  el.value=el.id==='formAccess'&&(askDrafts.get(val('pid'))?.askAccess||pby(val('pid')).settings.askAccess)==='chat'?'chat':'read';
  return startSetup(val('pid'),'form');
 }
 if(['delivery','formAccess','taskAccess'].includes(el.id)){
  const task=el.id==='taskAccess',id=task?jby(opened).origin:val('pid');
  if(pby(id)&&!!pby(id).fullAccess!==(el.value==='full'))saveAccess(id,el.value,task?'task':'form');
 }
 if(el.id==='chatModel'){modelSlider('');askDrafts.set(dockPid,askValues('chat'));updateIntent();return}

 if(!prefix)return;
 if(el.id===prefix+'Model')$(prefix+'Effort').innerHTML=effortOptions(el.value,'');
 if(prefix==='follow')followDrafts.set(opened,manualValues(prefix));
 if(prefix==='task'){
  askDrafts.set('task:'+opened,askValues(prefix));
  $('taskShare').parentElement.parentElement.hidden=val('taskAccess')!=='read';
 }
});
function autonomyLine(id,key,project=''){
 const n=StudioUI.autonomyLevel(key),[,name,description]=StudioUI.autonomyLevels[n-1];
 return '<div class="autonomyControl"><label class="budget"><span class="between">'+(project?'Autonomy':'Default autonomy')+' <output>'+name+' · '+n+'/5</output></span>'+
  '<input type="range" id="'+id+'" min="1" max="5" step="1" value="'+n+'" data-autonomy="'+esc(project)+'" aria-label="Project autonomy" aria-valuetext="'+name+'" aria-describedby="'+id+'Help">'+
  '<span class="between"><span>More guidance</span><span>Fewer questions</span></span></label>'+
  '<div class="finePrint" id="'+id+'Help">'+description+'</div>'+
  (project?'<small>Applies to new Ask and Delegate requests. Required approvals and file permissions stay the same.</small>':'')+'</div>';
}
document.addEventListener('change',e=>{
 const input=e.target,project=input.dataset.autonomy;
 if(!project)return;
 const autonomy=StudioUI.autonomyLevels[Number(input.value)-1][0];
 rpc('projectAutonomy',{pid:project,autonomy});
});
const budgetNames=['','Save tokens','Economical','Balanced','Thorough','Max reasoning'];
const budgetValues=id=>({budget:Number(val(id)||3),effort:'',max:'persistent'});
function budgetLine(id,value=3){
 return '<label class="budget"><span class="between">Reasoning <output>'+budgetNames[value]+' · '+value+'/5</output></span>'+
  '<input id="'+id+'" type="range" min="1" max="5" step="1" value="'+value+'" aria-label="Reasoning preference" aria-valuetext="'+budgetNames[value]+'">'+
  '<span class="between"><span>Save tokens</span><span>Max reasoning</span></span><small class="finePrint" id="'+id+'Help">'+esc(StudioUI.budgetHelp[value])+'</small></label>';
}
document.addEventListener('input',e=>{
 const input=e.target,line=input.closest('.budget');
 if(!line||input.id==='effortSlider')return;
 const n=Number(input.value);
 if(input.hasAttribute('data-autonomy')){
  const [,name,description]=StudioUI.autonomyLevels[n-1];
  input.setAttribute('aria-valuetext',name);
  line.querySelector('output').textContent=name+' · '+n+'/5';
  $(input.id+'Help').textContent=description;return;
 }
 input.setAttribute('aria-valuetext',budgetNames[n]);
 line.querySelector('output').textContent=budgetNames[n]+' · '+n+'/5';
 $(input.id+'Help').textContent=StudioUI.budgetHelp[n];
 if(input.id==='chatBudget'){drafts.set(dockPid,n);updateIntent()}
 if(input.id==='taskBudget')drafts.set('task:'+opened,n);
});
function usage(j){
 const list=[j];for(const item of list)list.push(...(byLead.get(item.id)||[]));
 const sum=k=>list.reduce((a,b)=>a+Number(k==='uncached'?Math.max(0,(b.inputs||0)-(b.cached||0)):b[k]||0),0).toLocaleString();
 return '<div class="usage">'+(list.length>1?'Team · '+list.length+' assignments':'This assignment')+' · '+sum('usage')+' tokens<br>'+sum('uncached')+' uncached input · '+sum('cached')+' cached input · '+sum('outputs')+' output</div>';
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
let contactTarget=null;
const needsAnswer=j=>j?.status==='paused'&&!!j.question;
const canContact=j=>j?.saved&&j.thread&&!j.archived&&(needsAnswer(j)||['review','failed','interrupted','completed'].includes(j.status));
function drawContacts(project){
 const hub=$('contactHub'),box=$('contactItems');
 const jobs=data.jobs.filter(j=>!j.archived&&j.origin===project&&!j.superseded);
 const answered=new Set(jobs.filter(j=>j.contactFor&&['running','waiting','queued','completed'].includes(j.status)).map(j=>j.contactFor));
 const entries=jobs.filter(j=>!answered.has(j.id)&&(waiting(j)||j.contactFor&&j.status==='completed'));
 const count=entries.filter(waiting).length;
 hub.hidden=!entries.length;
 const label=[count?'Needs your attention · '+count:'',entries.length>count?'Team replies · '+(entries.length-count):''].filter(Boolean).join(' · ');
 if($('contactCount').textContent!==label)$('contactCount').textContent=label;
 const html=entries.sort((a,b)=>Number(needsAnswer(b))-Number(needsAnswer(a))).map(j=>{
  const question=needsAnswer(j),approval=j.status==='approval',responded=j.status==='completed';
  const note=question?j.question:responded?j.result:j.problem||j.wait?.detail||j.activity||'Open this assignment for details.';
  const tail=!question&&!approval&&!responded&&j.result?j.result.slice(-340):'';
  return '<article><strong>'+esc(j.role)+'</strong><small>'+esc(j.title)+'</small>'+
    '<p class="questionLabel">'+esc((note||'').slice(0,1200))+'</p>'+(tail?'<p>'+esc(tail)+'</p>':'')+
    '<div class="row wrap">'+(j.bridge==='goalReview'?reviewSaved(j):j.canRecover?recoverButton(j):canContact(j)?btn('contact',j.id,question?'Answer & resume':'Reply','primary'):'')+
    btn('contactopen',j.id,contactAction(j),approval||supervisedStart(j)||pendingCheck(j)?'primary':'link')+
    (responded?btn('archive',j.id,'Archive','link'):'')+'</div></article>';
 }).join('');
 if(box._last!==html){box.innerHTML=html;box._last=html}
}
function contactAgent(j){
 if(!canContact(j))return notify('This request changed. Check the Director panel.');
 const question=needsAnswer(j);
 contactTarget={id:j.id,pid:j.origin,thread:j.thread,questionSeq:j.questionSeq,question,status:j.status};
 const note=question?j.question:[j.problem,j.result||j.latest].filter(Boolean).join('\n\n');
 popup((question?'Answer ':'Reply to ')+j.role,'<p class="sub">'+esc(j.title)+'</p><div class="contactBody">'+esc(note)+'</div>'+
 '<label>Your reply<textarea required maxlength="5000" id="contactReply" rows="4"></textarea></label>',
 question?'Resumes this assignment in the same chat with its existing permissions.':pby(j.origin)?.runtime?.enabled?'Autonomous follow-up in this agent’s chat.':'Same agent chat · Read files only. The original task and its Git changes stay separate.',
 question?'Answer & resume':'Send reply','contact');
 $('contactReply').focus();
}
function sendContact(target,message){
 if(StudioUI.goalCommand(message.body)!==null)return reviewCommand(target.pid,message,'contact');
 const j=jby(target.id);
 if(!canContact(j)||j.status!==target.status||j.origin!==target.pid||j.thread!==target.thread||j.questionSeq!==target.questionSeq)return notify('This request changed. Review your draft before sending.');
 if(target.question)return rpc('answerOwner',{id:j.id,pid:j.origin,thread:j.thread,questionSeq:j.questionSeq,...message});
 rpc('new',{contact:true,kind:'custom',role:j.role,pid:j.origin,follow:j.id,thread:j.thread,brief:message.body,files:message.files,delivery:pby(j.origin)?.runtime?.enabled?'full':'read',share:false,overrides:nextSettings(j)});
}
function drawDock(){
 const old=$('target').value;
 if(!pby(old)||!$('target').matches(':focus'))$('target').innerHTML=projectOptions(pid!=='all'?pid:old);
 const p=pby($('target').value);
 $('compose').hidden=!p;
 if(!p){
  if(dockPid)draftTexts.set(dockPid,{text:val('request'),mode:val('intent'),steerTarget});
  dockPid='';lastChat='';steerTarget=null;
  $('contactHub').hidden=true;
  $('conversation').innerHTML='<p class="hint">Add a project or restore one to use the Director.</p>'+action('manageProjects','Manage projects');
  return;
 }
 if(dockPid!==p.id){
  if(dockPid)draftTexts.set(dockPid,{text:val('request'),mode:val('intent'),steerTarget});
  dockPid=p.id;const draft=draftTexts.get(dockPid);
  $('request').value=draft?.text||'';$('intent').value=draft?.mode||'ask';steerTarget=draft?.steerTarget||null;
 }
 drawContacts(p.id);
 uploads.mount($('request'),dockFiles(p.id));
 const budget=$('requestBudget'),goal=val('intent')==='goal';
 const key=JSON.stringify([p.id,goal,p.fullAccess,p.runtime,p.directorThread,p.directorAccess,p.settings,p.path,fleet.models]);
 if(budget.dataset.key!==key){
  budget.dataset.key=key;
  composeChoices(p,goal);
 }
 updateIntent();
 refreshChat();
 const activeThread=latestAsk(p.id)?.thread,remote=historyByThread.get(activeThread);
 const rows=data.jobs.filter(j=>!j.archived&&!j.superseded&&direct(j)&&j.origin===p.id&&(!activeThread||!j.thread||j.thread===activeThread||live(j))).slice(0,24).reverse();
 if(remote)rows.push(...remote.turns.map(t=>({...t,desktop:true})));
 rows.sort((a,b)=>a.created-b.created);
 const html=rows.map(j=>j.desktop?desktopRow(j):'<div class="question">'+esc(j.brief)+uploads.history(j)+'</div>'+goalLink(j)+steerHistory(j)+'<article><div class="between">'+jobTag(j,'Director')+label(j.status)+'</div>'+recoveryNote(j)+waitInfo(j)+answer(j.result||j.latest||(!j.problem&&(j.activity||'Queued'))||'')+(j.problem?'<p class="warning">'+esc(problemText(j))+'</p>'+(p.id!=='lab'?btn('agentaccess',p.id,'Check agent access','link'):''):'')+(j.status==='approval'?decision(j,JSON.parse(j.changes||'null')):pendingCheck(j)?agentFooter(j,null):'')+(j.thread===activeThread&&remote?.turns.length?'':externalReply(j,j.result||j.latest))+'<div class="between wrap">'+chatLink(j.saved&&j.thread)+recoverButton(j)+withdrawButton(j)+archiveButton(j)+'</div>'+(['failed','review'].includes(j.status)&&j.phase==='ask'&&j.saved&&j.thread&&!['checked','goalReview'].includes(j.bridge)?btn('freshdraft',j.id,'Edit and retry','link'):'')+'</article>').join('')||
 '<div class="intro">'+avatar('Studio Director')+'<h2>What’s next?</h2><p>Ask about '+esc(p.name)+' or delegate a goal. I’ll brief the manager and bring back the team’s findings.</p><button data-act="new" class="link">Set up a goal '+icon('arrow',13)+'</button></div>';
 const content=html+(remote?.offline?'<p class="hint">Reconnecting to ChatGPT. Recent messages may be missing.</p>':'');
 if(lastChat!==content){const c=$('conversation'),bottom=c.scrollHeight-c.scrollTop-c.clientHeight<40;c.innerHTML=content;if(bottom||!lastChat)c.scrollTop=c.scrollHeight;lastChat=content}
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
 $('new').disabled=!available||!fleet.models?.length||!data.projects.length;
 const count=data.archivedProjects?.length||0;
 $('manageProjects').innerHTML=icon('archive')+'<span>Manage projects</span>'+(count?'<b title="Archived projects">'+count+'</b>':'');
 $('notice').textContent='Studio Board  0.8.3';
 for(const b of document.querySelectorAll('[data-tab]')){
   b.setAttribute('aria-pressed',b.dataset.tab===tab);
   if(b.dataset.tab==='inbox'){const n=jobs.filter(waiting).length;b.innerHTML=icon('inbox')+'Inbox'+(n?'<b>'+n+'</b>':'')}
 }
 drawDock();if(opened)drawInspect();
 if(drag)return;
 if(!data.projects.length&&tab!=='live'){
  teamMap.leave();
  $('body').innerHTML=empty('All projects archived','Restore a project from Manage projects or add a new one.')+action('manageProjects','Manage projects');
  return;
 }
 if(tab==='network'){
  const external=fleet.tasks.filter(t=>!t.job),groups=chosen();
  if(pid==='all'&&external.some(t=>!t.pid))groups.push({id:'unassigned',name:'Unassigned'});
  teamMap.show(groups,jobs,external,data.deps,pid);return;
 }
 teamMap.leave();
 const box=$('body'),old=box.querySelector('.scrollable'),sx=old?.scrollLeft||0,sy=old?.scrollTop||0;
 if(tab==='settings')renderProjectSettings(box);
 else if(tab==='live')renderLive();
 else if(tab==='history')box.innerHTML=historyPage(jobs);
 else box.innerHTML=({board:kanban,inbox:inbox,history:historyList,messages:messages,knowledge:knowledge,tests:tests})[tab](jobs);
 const scroll=box.querySelector('.scrollable');if(scroll){scroll.scrollLeft=sx;scroll.scrollTop=sy}
}
function learningCard(p){
 const {rows=[],enabled=true,trials=false}=p.economy||{};
 const count=rows.reduce((n,r)=>n+r.n,0);
 const groups=new Map();
 for(const r of rows){
  if(!groups.has(r.group))groups.set(r.group,[]);
  groups.get(r.group).push(r);
 }
 const avg=(n,d)=>Math.round(n/d).toLocaleString();
 const table=[...groups].map(([group,items])=>'<section><h4>'+esc(group)+'</h4>'+items.map(r=>{
  const cost=r.cost===null?'No usable results':r.priced?(r.cost/1000000).toLocaleString(undefined,{maximumSignificantDigits:4})+' cost units':avg(r.cost,1)+' weighted tokens';
  return '<div class="costRow"><div><b>'+esc(r.model)+' · '+esc(r.effort)+'</b><strong>'+esc(cost)+'</strong></div>'+
   '<small>'+r.wins+'/'+r.n+' usable · '+r.explicit+' rated · '+r.fixes+' fixes · '+avg(r.ms,1000*r.n)+'s average'+(r.n<3?' · Collecting data':'')+'</small>'+
   '<small>Average tokens · '+avg(r.fresh,r.n)+' input · '+avg(r.cached,r.n)+' cached · '+avg(r.output,r.n)+' output</small></div>';
 }).join('')+'</section>').join('');
 return '<section class="learningCard"><div class="between wrap"><strong>Model learning</strong>'+btn('economy',p.id,'Configure','link')+'</div>'+
  '<p class="hint">'+(enabled?'Economical · '+(trials?'Comparisons enabled':'Learn from existing work'):'Automatic selection paused')+' · '+count+' measured assignment'+(count===1?'':'s')+'</p>'+
  (count?'<details><summary>Compare models by task</summary><p class="hint">Cost per usable result includes unsuccessful attempts. Completed tasks count as usable unless you flag them. Input excludes cached tokens. Each row uses up to 20 recent runs.</p>'+table+'</details>':'<small>Comparable results will appear after specialists finish work.</small>')+'</section>';
}
function learningSettings(p){
 editing=p.id;
 const {rows=[],enabled=true,trials=false,rates=[]}=p.economy||{};
 const models=[...new Set([...(fleet.models||[]).map(m=>m.id),...rates.map(x=>x[0]),...rows.map(r=>r.model)])];
 const fields=models.map(id=>{
  const rate=rates.find(x=>x[0]===id);
  return '<div class="costInputs" data-rate="'+esc(id)+'"><b>'+esc(id)+'</b><div class="row">'+
   ['Input','Cached','Output'].map((label,i)=>'<label>'+label+'<input type="number" step="any" min="0" max="1000000000" placeholder="—" value="'+(rate?.[i+1]??'')+'"></label>').join('')+'</div></div>';
 }).join('');
 popup('Model learning · '+esc(p.name),checkbox('learnEnabled','Use project history on Economical',enabled)+
  '<p class="sub">Studio needs at least three runs per option. A switch requires lower typical cost and at least 15% lower average cost per usable result, with no worse success or rework rates and at most 25% more time.</p>'+
  checkbox('learnTrials','Try alternatives on routine and standard implementation tasks',trials)+
  '<p class="sub">Opt in to occasionally use another model at the same effort for a real assignment. Each task runs once. Shared decisions and complex work are excluded.</p>'+
  '<details><summary>Model rates per million tokens</summary><p class="sub">Use one currency or credit unit. Leave all three fields blank for estimated weights of 1 input, 0.1 cached and 4 output. Studio only compares options using the same pricing method.</p>'+fields+'</details>',
  'Local to this project. Applies to future assignments.','Save','modelLearning');
}
function submitLearning(){
 const rates=[];
 for(const row of document.querySelectorAll('#fields [data-rate]')){
  const values=[...row.querySelectorAll('input')].map(x=>x.value);
  if(values.every(v=>v===''))continue;
  if(values.includes('')||+values[0]<=0||+values[2]<=0){
   row.closest('details').open=true;
   return notify('Enter all three rates for '+row.dataset.rate+' or leave all three blank. Input and output must be positive.');
  }
  rates.push([row.dataset.rate,...values.map(Number)]);
 }
 rpc('modelLearning',{pid:editing,enabled:$('learnEnabled').checked,trials:$('learnTrials').checked,rates});
}
function rateWork(j){
 editing=j.id;
 popup('Review specialist result','<p class="sub">'+esc(j.role)+' · '+esc(j.title)+'</p><label>Outcome<select id="workResult">'+
  opts([['auto','Use recorded status'],['usable','Usable result'],['unusable','Unusable result'],['exclude','Exclude from learning']],j.outcome||'auto')+'</select></label>'+
  num('manualFixes','Extra rounds of fixes',j.extraFixes||0,0,99)+
  '<p class="sub">Studio recorded '+(j.attempt||0)+' revision rounds. Add only corrections made elsewhere. Exclude changes of scope or unrelated blockers.</p>',
  'This updates local model comparisons without restarting the assignment.','Save','workOutcome');
}
function manageProjects(){
 const active=data.projects,archive=data.archivedProjects||[];
 const list=(label,items,hidden)=>'<section class="archiveList"><h3>'+label+' · '+items.length+'</h3>'+
  (items.map(p=>{
   const busy=unfilteredFleet.tasks.filter(t=>(t.pid===p.id||t.origin===p.id)&&live(t)).length;
   return '<div class="between"><div><strong>'+esc(p.name)+'</strong>'+
    (busy?'<small>'+busy+' active</small>':'')+'<p class="sub">'+esc(p.path||p.runtime?.root||'No linked folder')+'</p></div>'+
    btn(hidden?'restoreproject':'archiveproject',p.id,hidden?'Restore':'Archive',hidden?'primary':'clickable')+'</div>';
  }).join('')||'<p class="sub">'+(hidden?'No archived projects.':'No visible projects.')+'</p>')+'</section>';
 popup('Manage projects',list('Visible',active,false)+list('Archived',archive,true),
  'Archiving hides a project on this PC. Files, conversations and settings stay intact. Existing work continues. Restore a project here at any time.','','manageProjects');
}
function renderProjectSettings(box){
 const projects=chosen();
 const key=JSON.stringify(projects.map(p=>[p.id,p.name,p.fullAccess,p.runtime,p.path,p.settings,p.economy,p.gitPermissions]));
 if(box.querySelector('.projectSettings')?.dataset.key===key)return;
 const focused=document.activeElement?.dataset.autonomy;
 box.innerHTML='<section class="projectSettings">'+projects.map(p=>
  '<article class="panel"><div class="between wrap"><h2>'+esc(p.name)+'</h2>'+'<div class="row">'+btn('archiveproject',p.id,icon('archive',15)+' Archive','link')+btn('configure',p.id,'More settings '+icon('settings',15),'link')+'</div></div>'+
  runtimeRow(p)+(p.runtime?.enabled?'<p class="finePrint">All roles · Windows account access · Network on · Automatic plans and completion</p>':autonomyLine('autonomy-'+p.id,p.settings.autonomy,p.id))+
  '<div class="projectDefaults"><span>Team defaults</span><strong>'+esc(budgetNames[p.settings.budget||3])+' · Up to '+p.settings.cap+' specialists</strong></div>'+
  '<div class="projectDefaults"><span>Workspace</span><strong>'+esc(p.runtime?.enabled?p.runtime.root:p.fullAccess?'Project edits':p.path?'Git connected':'Briefs only')+'</strong></div>'+
  (p.fullAccess&&p.path?'<div class="projectDefaults"><span>Git access</span><strong>'+[p.gitPermissions?.branches?'Create branches':'',p.gitPermissions?.commits?'Commit files':'',p.gitPermissions?.push?'Push to origin':''].filter(Boolean).join(' · ')+
    '</strong>'+btn('gitsettings',p.id,'Git permissions','link')+'</div>':'')+learningCard(p)+'</article>'
 ).join('')+'</section>';
 box.querySelector('.projectSettings').dataset.key=key;
 if(focused)$('autonomy-'+focused)?.focus({preventScroll:true});
}
function historyPage(jobs){
 const archived=data.jobs.filter(j=>j.archived&&(pid==='all'||j.pid===pid));
 const hidden=data.hidden.filter(r=>pid==='all'||r.pid===pid);
 const count=archived.length+hidden.length;
 const tools='<div class="between historyTools"><div class="row filters"><button data-act="recent" aria-pressed="'+(!archivedView)+'">History · '+jobs.length+'</button><button data-act="archived" aria-pressed="'+archivedView+'">Archived · '+count+'</button></div></div>';
 if(!archivedView)return tools+historyList(jobs);
 return tools+'<p class="hint">Hidden on this PC. Original chats, results and Git branches are preserved.</p>'+
 (count?(archived.length?historyList(archived):'')+hidden.map(r=>'<div class="panel message between"><span>'+esc(r.title)+'</span>'+btn('unhide',r.key,'Restore')+'</div>').join(''):empty('No archives','Finished and failed tasks can be archived from their details.'));
}
function historyList(jobs){
 return jobs.length?'<div class="panel records">'+jobs.map(j=>'<div class="historyEntry"><button data-task="'+j.id+'">'+avatar(j.role)+'<div><b>'+esc(j.title)+'</b><p>'+esc(j.role)+' · '+esc(pby(j.pid)?.name)+'</p></div>'+label(j.status)+'<time>'+date(j.created)+'</time></button>'+archiveButton(j)+'</div>').join('')+'</div>':empty('No saved tasks','Start a goal or ask the Director.');
}
function inbox(jobs){
 return jobs.some(waiting)?historyList(jobs.filter(waiting)):empty('You’re all caught up','Plans, goals, paused work and failed checks will appear here.');
}
function messages(jobs){
 const events=data.events.filter(e=>!jby(e.job)?.archived&&['publish','note','read','delegate','plan','relay'].includes(e.kind)&&(pid==='all'||jby(e.job)?.origin===pid));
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
const teamMap=StudioUI.networkView($('body'),{esc,icon,avatar,label,drawTask});
function externalReply(j,shown){
 if(j.retryAt||j.bridge==='goalReview')return '';
 const r=fleet.tasks.find(t=>t.job===j.id&&t.external);
 const reply=r?.reply||r?.note;
 if(j.phase==='ask'&&historyByThread.get(j.thread)?.turns.length)return '';
 return reply&&reply!==shown?'<p class="hint">Latest in ChatGPT</p>'+answer(reply):'';
}
function knowledge(){
 const p=pby(current());if(!p)return '';
 const notes=data.memory.filter(n=>n.pid===p.id);
 return '<div class="between wrap"><select id="memoryProject">'+projectOptions(p.id)+'</select><div class="row">'+action('note','New note','primary')+action('backups','Backups')+'</div></div><p class="hint">Approved results and owner notes are available to this project’s agents.</p>'+ (notes.map(n=>'<article class="message panel"><div class="between"><b>'+esc(n.source.split(' · ')[0])+'</b><time>'+date(n.created)+'</time></div><p class="text">'+esc(n.body)+'</p></article>').join('')||empty('No notes yet','Add a project rule or accept a completed goal.'));
}
function vmSettings(v){
 const field=(key,name,example)=>'<label>'+name+'<input autocomplete="off" id="'+key+'" placeholder="'+esc(example)+'" value="'+esc(v[key]||'')+'"></label>';
 return '<details id="vmSettings"><summary>VM testing · PowerShell 7</summary>'+
  '<p class="sub">Use a trusted local script. It runs as your Windows account in the checkout being tested. Keep passwords and tokens out of these fields.</p>'+
  field('vmScript','Runner script','C:\\Tools\\Runner.ps1')+
  field('vmCheck','Worker check arguments','[["-Check","guest1"],["-Check","guest2"]]')+
  '<p class="sub">Use a JSON list of arguments for each action. For a single check covering all guests, enter one list.</p>'+
  field('vmSimulate','Simulation arguments (optional)','["-Simulate"]')+
  field('vmRun','Live test arguments (optional)','["-Run"]')+
  checkbox('vmAuto','Run live VM tests after successful project tests, including candidates',v.vmAuto)+
  '<p class="sub">Check workers and simulate from Tests first. Only enable automatic runs when the runner waits for completion and fails on blocked or failed tests.</p></details>';
}
let gitDialog;
function showGitAccess(m){
 const p=pby(m.pid);
 if(m.saved){if(mode==='gitPermissions')$('modal').close();render();return}
 if(!p?.fullAccess)return;
 gitDialog={pid:p.id,folder:p.path,origin:m.origin};
 popup('Git permissions · '+p.name,
  '<p class="sub">Full access assignments only. These permissions apply to future turns in this checkout.</p>'+
  checkbox('gitBranches','Create a branch and optionally switch to it',p.gitPermissions?.branches)+
  checkbox('gitCommits','Commit selected project files on the current branch',p.gitPermissions?.commits)+
  (m.origin?checkbox('gitPush','Push the current branch to this GitHub origin',p.gitPermissions?.push&&p.gitPermissions.origin===m.origin)+'<p>'+esc(m.origin)+'</p><label>Saved GitHub username (optional)<input id="gitAccount" maxlength="39" autocomplete="off" value="'+esc(p.gitPermissions?.origin===m.origin?p.gitPermissions.account??'':m.origin.split('/')[3])+'"></label>':'<p>Push needs one HTTPS GitHub origin without embedded credentials.</p>'),
  'Uses the existing Git credential manager. No force push, deletion or general internet access.','Save permissions','gitPermissions');
}
let guestProject='';
const guestPair=pid=>data.guesthouse?.find?.(g=>g.pid===pid);
const guestOptions={agents:'Allow project agents to use Guesthouse',observe:'Allow guest screenshots in assignment chats',automate:'Allow guest input and automated tests',power:'Allow start and graceful shutdown',workers:'Enable the installed PublicOrder worker kit',privateServer:'Allow the private server and relay',savedLogin:'Allow the enrolled Rockstar sign-in helper'};
function chooseGuests(m){
 const p=pby(m.pid);
 if(!p||!m.machines)return;
 const pair=guestPair(p.id)||{};
 guestProject=p.id;
 const choices=[['','Select a Windows guest'],...m.machines.map(g=>[g.name,g.name+' · '+(g.running?'running':'offline')+(g.allowed?'':' · MCP off')])];
 const po=p.name==='GTAV_PublicOrder';
 popup('Guesthouse · '+p.name,
  '<p class="sub">Only these guests are available to assignments. Enable local MCP on dedicated VMs. A guest viewer pauses input and capture.</p>'+
  ['A','B'].map((slot,i)=>'<label>Guest '+slot+'<select required id="guest'+slot+'">'+opts(choices,pair[slot]||(po?'FiveM-Tiny11-0'+(i+1):''))+'</select></label>').join('')+
  '<label>Approved procedure<select id="guestProfile">'+opts([['observe','Observation only'],['guest','Guest controls · optional pinned app'],['publicorder','PublicOrder · Agent and FiveM Enhanced']],pair.profile||(po?'publicorder':'observe'))+'</select></label>'+
  '<label>Guest controls only · same pinned app on both test taskbars<select id="guestPin">'+opts([['0','No launcher'],...Array.from({length:9},(_,i)=>[String(i+1),'Windows + '+(i+1)])],String(pair.pin||0))+'</select></label>'+
  Object.entries(guestOptions).map(([key,title])=>checkbox('guest_'+key,title,pair[key])).join('')+
  '<div class="row">'+num('guestLimit','Client limit',pair.limit||4,1,4)+num('guestTimeout','Timeout (s)',pair.timeout||180,30,240)+num('guestDays','Evidence (days)',pair.retention||7,1,30)+'</div>'+
  '<label>Missing target<select id="guestRecovery">'+opts([['pause','Pause'],['recheck','Recheck once without replaying input']],pair.recovery)+'</select></label>',
  'These grants are independent of file edits and shell access. They do not enable general internet access or publishing. Chat history and private kit reports have separate retention.','Save and enable','guestBind');
 const profile=$('guestProfile');
 const showOptions=()=>{
  for(const id of ['guest_workers','guest_privateServer','guest_savedLogin','guestLimit'])$(id).closest('label').style.display=profile.value==='publicorder'?'':'none';
  $('guestPin').closest('label').style.display=profile.value==='guest'?'':'none';
  $('guest_automate').closest('label').style.display=profile.value==='observe'?'none':'';
 };
 profile.onchange=showOptions;
 showOptions();
}
function guestPanel(p){
 const pair=guestPair(p.id);
 if(!pair)return '<div class="guestSetup">'+btn('guestsetup',p.id,'Connect Guesthouse VMs','link')+'</div>';
 return '<section class="guestSetup"><div class="between wrap"><strong>Guesthouse · '+esc(pair.profile)+'</strong><div>'+
  (pair.paused?'':btn('gueststop',p.id,'Stop control','danger'))+btn('guestsetup',p.id,'Manage pair','link')+btn('guestremove',p.id,'Disconnect','link')+'</div></div>'+
  '<p class="sub">'+(pair.paused?'Paused · save the pair to resume':pair.agents?'Agent tools enabled':'Manual only')+' · '+(pair.profile==='publicorder'?(pair.privateServer?'Private relay enabled':'Private relay disabled')+' · '+pair.limit+' client limit':pair.pin?'Pinned app '+pair.pin:'No launcher')+'</p>'+
  (pair.profile==='publicorder'&&!pair.paused? '<div class="row">'+btn('guestacceptance',p.id,'Run four-client test','primary')+'<small>Delegates one QA assignment · up to 30 min per turn · uses Codex allowance</small></div>':'')+
  '<div class="guestGrid">'+['A','B'].map(slot=>{
   const r=pair.runs.find(r=>r.slot===slot&&r.grantId===pair.id);
   const lease=pair.leases.find(l=>l.guest===pair[slot]);
   const controls=[...(pair.observe?[['capture','Capture'],['smoke','Test display']]:[]),...(pair.power?[['start','Start'],['stop','Shut down']]:[])];
   return '<div><strong>'+slot+' · '+esc(pair[slot])+'</strong><p class="'+(r?.status==='blocked'?'warning':'sub')+'">'+esc(lease?'Controlled by '+(jby(lease.job)?.role||'operator'):r?r.detail:'Ready to check')+'</p>'+
    (pair.paused||lease?'':controls.map(([op,title])=>btn('guestaction',p.id+'/'+slot+'/'+op,title)).join(' '))+'</div>';
  }).join('')+'</div>'+
  (pair.runs.length?'<details><summary>Recent guest evidence</summary>'+pair.runs.map(r=>'<div class="between wrap guestLog"><span>'+esc(new Date(r.created).toLocaleTimeString()+' · '+r.guest+' · '+r.action+' · '+r.detail)+'</span>'+
    (r.frames?btn('guestevidence',r.id,'Open evidence','link'):'')+'</div>').join('')+'</details>':'')+'</section>';
}
function testProject(p){
 const v=p.settings;
 const actions=(v.test?btn('check',p.id,'Queue test'):'')+
  (v.vmScript?btn('workers',p.id,'Check workers')+(v.vmSimulate?btn('simulate',p.id,'Simulate dispatch'):'')+
    (v.vmRun?btn('dispatch',p.id,'Queue live VM test'):''):'')+
  btn('configure',p.id,v.vmScript?'Test settings':'Set up tests & VMs','link');
 return '<div class="message panel"><b>'+esc(p.name)+'</b><p class="sub">'+esc(v.availability)+' · '+esc(v.test||'No project test command')+
  (v.vmAuto?' · Includes live VM tests':'')+'</p><div class="row wrap">'+actions+'</div>'+guestPanel(p)+'</div>';
}
function testKind(c){
 if(!c.command?.startsWith('{'))return '';
 const name=({workers:'Worker checks',simulate:'Simulation only',dispatch:'Live VM test',automatic:'Project + live VM tests'})[JSON.parse(c.command).mode];
 return name?' · '+name:'';
}
function tests(){
 const connected=chosen().some(p=>p.path);
 return (connected?'':'<p class="hint">Connect a Git repository in project Settings to run local tests.</p>')+'<div class="between"><h2>Test queue</h2>'+action('pilot','Test MCP handoff')+'</div><p class="hint">One validation at a time. Configure availability and a test command in Settings.</p>'+chosen().filter(p=>p.path).map(testProject).join('')+data.checks.filter(c=>pid==='all'||c.pid===pid).map(c=>'<div class="message panel"><div class="between"><b>'+esc(pby(c.pid)?.name)+testKind(c)+'</b>'+label(c.status)+'</div>'+(c.task?jobTag(jby(c.task),'Candidate · '+jby(c.task).title):'')+'<p class="text">'+esc(c.details)+'</p>'+(['queued','approval','running'].includes(c.status)?btn('stoptest',c.id,'Cancel'):'')+(c.status==='approval'?btn('runtest',c.id,'Run once'):'')+(['failed','passed','review'].includes(c.status)?btn('analyse',c.id,'Ask a tester'):'')+'</div>').join('');
}

// Reuse rendered Markdown across monitor ticks. Bound both entry count and size.
const renderedAnswers=new Map();
function answer(text){
 if(renderedAnswers.has(text))return renderedAnswers.get(text);
 const html='<div class="answer">'+StudioUI.format(text)+'</div>';
 if(text&&html.length<48000){
  if(renderedAnswers.size>=48)renderedAnswers.delete(renderedAnswers.keys().next().value);
  renderedAnswers.set(text,html);
 }
 return html;
}
const taskDrafts=new Map();
let pendingReply='';
function exchange(j,t){
 const delegated=j.lead||['director','worker','collect'].includes(j.phase);
 const prompt=j.brief.length>300?'<details class="longPrompt"><summary>'+esc(j.title)+'</summary>'+esc(j.brief)+'</details>':esc(j.brief);
 const output=j.result||j.latest||(!j.retryAt&&j.bridge!=='goalReview'&&(t?.reply||t?.note));
 return '<div class="question">'+(delegated?'<small>Team brief</small>':'')+prompt+uploads.history(j)+'</div>'+goalLink(j)+steerHistory(j)+
 '<div class="byline">'+avatar(j.role)+'<strong>'+esc(j.role)+'</strong></div>'+
 recoveryNote(j)+(output?answer(output):'')+
 (j.problem?'<p class="warning">'+esc(problemText(j))+'</p>':!output||live(j)&&j.status!=='approval'?'<p class="progressText">'+esc(j.activity||'Waiting for a response…')+'</p>':'')+
 externalReply(j,output);
}
let reviewVersion=null;
const supervisedStart=j=>j.status==='paused'&&!j.question&&j.activity==='Awaiting your approval to start';
function pendingCheck(j){
 if(j.status!=='waiting')return;
 const checkId=JSON.parse(j.changes||'null')?.checkId;
 return data.checks.find(x=>x.task===j.id&&x.status==='approval'&&(!checkId||x.id===checkId));
}
function contactAction(j){
 if(supervisedStart(j))return 'Review & start';
 if(pendingCheck(j))return 'Review tests';
 if(j.status==='approval')return j.phase==='director'?'Review plan':j.phase==='wrap'?'Review goal':'Review merge';
 return j.status==='paused'&&!j.question?'Check pause':'Details';
}
function agentFooter(j,c){
 if(j.archived)return '';
 if(j.status==='approval')return decision(j,c);
 if(supervisedStart(j))return '<div class="decision"><strong>Allow '+esc(j.role)+' to start?</strong><p>'+esc(j.title)+'</p><div class="row wrap">'+
  btn('resume',j.id,'Approve & start','primary')+btn('cancel',j.id,'Reject…','link')+'</div></div>';
 const test=pendingCheck(j);
 if(test){
  const prefs=pby(j.origin).settings;
  return '<div class="decision"><strong>Run this test on your PC?</strong><p>'+esc(prefs.test||test.details)+testKind(test)+'</p><div class="row wrap">'+
   (prefs.availability==='reserved'?btn('configure',j.origin,'Change test availability','primary'):btn('runtest',test.id,'Approve & run tests','primary'))+
   btn('seecheck',j.origin,'Open Tests','link')+btn('stoptest',test.id,'Cancel test','link')+'</div></div>';
 }
 let result='';
 if((j.phase==='worker'||j.phase==='custom'||j.apiMember)&&['completed','passed'].includes(j.status)){
  result='<div class="decision resultAction"><div class="row wrap">'+(j.outcome==='usable'?'<strong>✓ Result accepted</strong>':btn('acceptresult',j.id,'Accept result','primary'))+
    btn('outcome',j.id,'Rate result…','link')+'</div><small>Records your feedback. This does not merge files or restart work.</small></div>';
 }
 return result+replyBox(j);
}
function decision(j,c){
 const merge=c?.stage==='approval',plan=j.phase==='director';
 const check=merge&&data.checks.find(x=>x.id===c.checkId);
 const status=merge?(check?.status==='passed'?'Tests passed after this reply':check?'Tests '+esc(check.status):'Check the test report')+' · '+c.files.length+' file'+(c.files.length===1?'':'s'):plan?'The team is waiting for your approval.':'Review the final report before accepting.';
 const question=merge?'Ready to merge these changes?':plan?'Should the team start this plan?':'Does this meet your goal?';
 return '<div class="decision"><strong>'+question+'</strong><p>'+status+'</p>'+
 (c?.risk||c?.sensitive?'<p class="warning">'+esc(c.risk||'These changes include sensitive files.')+'</p>':'')+
 '<div class="row wrap">'+(merge?btn('merge',j.id,'Review & approve merge…','primary'):btn('approve',j.id,plan?'Approve plan':'Accept goal','primary'))+
 btn('revise',j.id,'Request changes…','alt')+btn('cancel',j.id,'Reject…','link')+'</div></div>';
}
function replyChoices(j){
 const p=pby(j.origin),next=nextSettings(j);
 const v=askDrafts.get('task:'+j.id)||{...p.settings,...(next?{askModel:next.model,askEffort:next.effort,budget:next.budget}:{}),askAccess:j.thread===p.directorThread?baseline(p):'read'};
 const local=pby(j.origin).fullAccess||direct(j)&&['chat','edit','guarded'].includes(v.askAccess);
 return '<div '+(local?'hidden':'')+'>'+shareLabel(j)+'</div>'+(direct(j)?askControls('task',v,pby(j.origin)):budgetLine('taskBudget',drafts.get('task:'+j.id)??v.budget)+manualFields('follow',followDrafts.get(j.id)||next||{})+(p.runtime?.enabled?'<small>Autonomous · Files and network</small>':local?'<small class="warning">Full access · edits and commands in this project</small>':''));
}
function replyBox(j){
 const running=j.status==='running',queue=['queued','waiting'].includes(j.status)&&!j.changes;
 const contact=needsAnswer(j)||j.problem&&canContact(j);
 if(j.bridge==='goalReview'||desktopPending(j)||j.archived||!contact&&!running&&!queue&&!(j.saved&&closed(j)))return '';
 const hints=proposals(j).slice(0,3).map((x,i)=>btn('suggest',i,esc(x),'quick')).join('');
 const label=contact?(needsAnswer(j)?'Answer & resume':'Reply'):running?'Steer':queue?'Queue':'Send';
 return '<form id="replyBox" data-job="'+j.id+'" data-mode="'+label+'" data-question="'+(j.questionSeq||0)+'" data-turn="'+esc(j.turnId||'')+'">'+
 '<div id="taskHints" class="suggested">'+hints+'</div>'+(contact?'<p class="hint">'+(needsAnswer(j)?'Answer the question to continue this assignment.':pby(j.origin)?.runtime?.enabled?'Autonomous follow-up in this agent’s chat.':'Reply in this agent’s chat · Read files only. Saved changes remain separate.')+'</p>':!queue&&!running?replyChoices(j):'')+'<div class="replyInput"><textarea required id="replyText" aria-label="Message agent" rows="2" maxlength="5000" placeholder="'+(running?'Guide this turn…':queue?'Add instructions for the next turn…':'Ask a follow-up…')+'"></textarea>'+
 '<div class="between"><small>'+(running?'Same turn':queue&&j.retryAt?'Local only until unlocked':queue?'Next turn':'Same chat')+'</small><button class="primary" type="submit">'+(queue&&j.retryAt?'Save note':label)+'</button></div></div></form>';
}
const taskPolicy=j=>JSON.parse(j.policy||'null')||pby(j.origin).settings;
const nextSettings=j=>taskPolicy(j).nextChoice;
const manualFields=(prefix,v)=>askControls(prefix,{askModel:v.model,askEffort:v.effort},null,true);
const manualValues=prefix=>({model:val(prefix+'Model'),effort:val(prefix+'Effort')});
function agentHeader(j){
 const next=nextSettings(j);
 const editable=!j.archived&&!desktopPending(j)&&!['desktop','goalReview'].includes(j.bridge)&&(live(j)||j.saved);
 return meta(j)+(editable?btn('adjust',j.id,'Model & reasoning ⚙','link agentSettings'):'')+
  (next?'<small class="model">Next · '+esc([next.model||'Automatic',next.effort].filter(Boolean).join(' · '))+'</small>':'');
}
function overrideDialog(j,index){
 const policy=taskPolicy(j),planned=index!==undefined,task=planned?JSON.parse(j.plan)[index]:null;
 const deferred=!planned&&(!['paused','queued','waiting'].includes(j.status)||JSON.parse(j.changes||'null')?.stage==='testing');
 overrideTask={id:j.id,phase:j.phase,status:j.status,attempt:j.attempt,...(planned?{index,role:task.role}:{})};
 const current=planned?policy.specialistOverrides?.find(x=>x.index===index)||{}:
  policy.nextChoice||{model:j.model,effort:j.pin||j.effort};
 const hint=planned?'Applies only to this specialist when you approve the plan.':
  deferred?'Applies to the next Studio reply or revision for this task. Work in progress continues unchanged.':
  'Applies when this agent next runs. Access and approvals stay unchanged.';
 return popup('Model & reasoning','<strong>'+esc(task?.role||j.role)+'</strong>'+
  (!planned&&j.phase!=='ask'?budgetLine('agentBudget',current.budget??policy.budget??3):'')+
  manualFields('agent',current)+'<p class="sub">Select Automatic and Default to let Studio choose both. ChatGPT uses its own settings for shared turns.</p>',
  hint,'Save','adjust');
}
function planChoice(j,task,tasks){
 try{
  const policy=StudioUI.specialistPolicy(JSON.parse(j.policy||'{}'),task,tasks);
  policy.delivery=policy.delivery&&task.delivery!=='read'?task.delivery:null;
  const choice=StudioUI.routeSpecialist(fleet.models||[],policy,task.role,pby(j.origin)?.economy);
  return '<p class="hint">'+esc(choice.reason)+'</p>';
 }catch{return '<p class="hint">Waiting for a compatible model</p>'}
}
function drawInspect(){
 const j=jby(opened);if(!j)return;
 const box=$('inspect'),p=pby(j.origin),events=data.events.filter(e=>e.job===j.id||e.target===j.id).slice(0,20);
 const children=[...(byLead.get(j.id)||[])].reverse(),deps=data.deps.filter(e=>e.child===j.id).map(d=>jby(d.parent));
 const related=[...new Set([jby(j.lead),jby(j.source),...deps,...children].filter(x=>x&&!x.archived))];
 const t=fleet.tasks.find(t=>t.job===j.id),candidate=JSON.parse(j.changes||'null');
 const prior=[];
 for(let prev=jby(j.follow);prev&&prev.origin===j.origin&&!prior.includes(prev)&&prior.length<12;prev=jby(prev.follow))prior.push(prev);
 const remote=direct(j)&&latestAsk(j.origin)?.id===j.id?historyByThread.get(j.thread)?.turns||[]:[];
 const earlier=prior.reverse().filter(x=>!x.archived&&!x.superseded);
 const history=[...earlier,...remote.filter(x=>x.created<j.created).map(x=>({...x,desktop:true}))]
  .sort((a,b)=>a.created-b.created).map(x=>x.desktop?desktopRow(x):exchange(x)).join('');
 const more='<details class="taskInfo"><summary>Task details & settings</summary>'+
 '<h3>'+esc(j.title)+'</h3><p class="hint">'+esc(j.reason||'Historical task')+' · '+['Low','Normal','High'][j.priority]+' priority</p>'+usage(j)+
  ((j.phase==='worker'||j.apiMember)&&['completed','passed','failed','review'].includes(j.status)?'<div class="between wrap"><small>'+(j.workMs?Math.round(j.workMs/1000)+'s active · ':'')+((j.attempt||0)+(j.extraFixes||0))+' fixes · '+esc(({usable:'Usable',unusable:'Unusable',exclude:'Excluded'})[j.outcome]||'Recorded status')+'</small>'+btn('outcome',j.id,'Rate result','link')+'</div>':'')+
 changesPanel(j)+
 '<div class="row wrap commands">'+btn('move',j.key,'Move to project')+
 (desktopPending(j)?'':live(j)?btn('priority',j.id,'Priority'):btn('reuse',j.id,'Use brief'))+
 (!desktopPending(j)&&live(j)&&j.status!=='approval'?btn('cancel',j.id,'Cancel task','red'):'')+

 (good(j)?btn('forward',j.id,'Hand off'):'')+
 (good(j)&&data.projects.length>1?btn('relay',j.id,'Share excerpt'):'')+
 (j.lane?btn('unlane',j.id,'Reset column'):'')+'</div>'+
 (related.length?'<h3>Related work</h3>'+related.map(x=>'<div class="between related">'+jobTag(x,x.role)+label(x.status)+'</div>').join(''):'')+
 (j.packet?'<details><summary>Handoff</summary>'+answer(j.packet)+'</details>':'')+
 '<details><summary>Activity</summary>'+events.map(e=>'<div class="related between"><span>'+esc(e.body.slice(0,200))+'</span><time>'+time(e.at)+'</time></div>').join('')+'</details></details>';
 const html='<header class="threadBar"><div><strong>'+esc(pby(j.pid)?.name)+'</strong>'+agentHeader(j)+'</div>'+(j.wait&&j.status==='waiting'?'<span class="label waiting">Waiting for '+esc(j.wait.who)+'</span>':label(j.status))+
 '<button type="button" class="link" data-act="float" title="Toggle floating window">⇱</button><button type="button" class="link" data-act="close" title="Close chat">✕</button></header>'+
 '<div class="threadBody">'+(history?'<details class="earlier"><summary>Earlier messages</summary>'+history+'</details>':'')+
 (j.origin!==j.pid?'<p class="warning">Work runs in '+esc(p.name)+'.</p>':'')+
 waitInfo(j)+(j.status==='review'&&!j.archived&&candidate?.stage==='editing'&&/diff .*--check|Git check failed/i.test(j.problem||'')?
  '<div class="message panel"><strong>Saved worktree</strong><p class="text">'+esc(candidate.path)+'</p><p>Fix the reported lines here. Retry checks and commits the saved changes locally, then runs tests. You approve the merge.</p>'+btn('recheckgit',j.id,'Retry Git check','primary')+'</div>':'')+exchange(j,t)+remote.filter(x=>x.created>=j.created).map(desktopRow).join('')+
 (eventsByJob.get(j.id)||[]).filter(e=>['revision','proposal'].includes(e.kind)).reverse().map(e=>e.kind==='revision'?'<div class="question"><small>Requested changes</small>'+esc(e.body)+'</div>':'<details><summary>Previous proposal</summary>'+answer(e.body)+'</details>').join('')+
 (j.status==='approval'&&j.phase==='director'?JSON.parse(j.plan).map((x,i,tasks)=>'<article class="planItem"><strong>'+(i+1)+'. '+esc(x.role)+'</strong>'+planChoice(j,x,tasks)+btn('specialist',i,'Model & reasoning ⚙','link agentSettings')+(x.newRoleReason?'<p class="hint">New role · '+esc(x.newRoleReason)+'</p>':'')+answer(x.brief)+(x.dependsOn.length?'<small>After step '+esc(x.dependsOn.join(', '))+'</small>':'')+'</article>').join(''):'')+
 (candidate?.stage==='merged'?'<p class="now">Tests passed and changes merged.</p>':'')+
 '<div class="row wrap chatTools">'+chatLink(j.saved&&j.thread)+archiveButton(j)+
 (direct(j)&&j.saved&&!j.archived&&j.thread!==pby(j.origin).directorThread?btn('usemain',j.id,'Use as main Director','link'):'')+
  recoverButton(j)+(desktopPending(j)?withdrawButton(j):needsAnswer(j)||supervisedStart(j)?'':j.status==='paused'?btn('resume',j.id,'Resume','primary'):['queued','waiting','running'].includes(j.status)?btn('pause',j.id,'Pause','link'):'')+
 (['failed','interrupted','review'].includes(j.status)&&!j.saved?btn('reuse',j.id,'Start over…','link'):'')+'</div>'+
 more+'</div>'+agentFooter(j,candidate);
 const same=box.dataset.job===opened;
 if(same&&box.querySelector('select:focus'))return;
 if(!same||box._last!==html){
  const old=box.querySelector('.threadBody'),pos=same?old?.scrollTop||0:0,expanded=same?[...box.querySelectorAll('details')].map(d=>d.open):[];
  const input=$('replyText'),focus=same&&input&&document.activeElement===input,selection=focus?[input.selectionStart,input.selectionEnd]:null;
  box.innerHTML=html;box._last=html;box.dataset.job=opened;
  box.querySelectorAll('details').forEach((d,i)=>d.open=!!expanded[i]);
  box.querySelector('.threadBody').scrollTop=pos;
  if($('replyText')){
   $('replyText').value=taskDrafts.get(opened)?.text||'';
   uploads.mount($('replyText'),taskFiles(opened));
   if(focus){$('replyText').focus({preventScroll:true});$('replyText').setSelectionRange(...selection)}
   taskHints();
  }
 }
 box.hidden=false;
}
function taskHints(){
 const el=$('replyText'),prefix=el.value.trimStart().toLowerCase();
 for(const b of $('taskHints').children)b.hidden=!b.textContent.toLowerCase().startsWith(prefix)||b.textContent.length<=prefix.length;
 el.readOnly=!!pendingReply;
 $('replyBox').querySelector('[type=submit]').disabled=!!pendingReply;
}
function fillTask(text){
 const el=$('replyText');if(!el||el.readOnly)return;
 el.value=text;el.focus();el.setSelectionRange(text.length,text.length);el.dispatchEvent(new Event('input',{bubbles:true}));
}
$('inspect').oninput=e=>{
 if(e.target.id!=='replyText')return;
 const {job,turn,mode}=$('replyBox').dataset;
 if(!e.target.value.trim())taskDrafts.delete(job);
 else taskDrafts.set(job,{...(taskDrafts.get(job)||{mode,turn}),text:e.target.value});
 taskHints();
};
$('inspect').onkeydown=e=>{
 if(e.target.id!=='replyText'||e.isComposing)return;
 if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();$('replyBox').requestSubmit()}
 if(e.key==='Tab'&&!e.shiftKey&&e.target.value.trim()&&e.target.selectionStart===e.target.value.length){
  const first=$('taskHints').querySelector('button:not([hidden])');if(first){e.preventDefault();fillTask(first.textContent)}
 }
};
$('inspect').onsubmit=e=>{
 e.preventDefault();if(pendingReply||pendingSteer||lastSent)return;
 const {job,turn,mode}=e.target.dataset,j=jby(job),draft=taskDrafts.get(job)||{turn,mode};
 const message=uploads.fields('replyText');if(!message)return;
 const {body,files}=message;
 if(changingAccess||!j||!draft||!body)return;
 if(draft.mode!==mode||draft.turn&&turn!==draft.turn){
  taskDrafts.set(job,{mode,turn,text:body});return notify('The turn changed. Review your draft and send again.');
 }
 if(StudioUI.goalCommand(body)!==null)return reviewCommand(j.origin,message,'task',job);
 pendingReply=job;taskHints();updateIntent();
 if(mode==='Reply'||mode==='Answer & resume'){
   if((j.questionSeq||0)!==Number(e.target.dataset.question))return notify('The agent’s question changed.');
   return sendContact({id:job,pid:j.origin,thread:j.thread,status:j.status,questionSeq:j.questionSeq,question:needsAnswer(j)},message);
 }
 if(mode==='Send')return rpc('new',{kind:direct(j)?'ask':'custom',role:j.role,pid:j.origin,brief:body,files,follow:job,thread:j.thread,share:!pby(j.origin).fullAccess&&(!direct(j)||val('taskAccess')==='read')&&!!$('taskShare')?.checked,overrides:direct(j)?askOverrides('task'):{...budgetValues('taskBudget'),...manualValues('follow')},delivery:!direct(j)&&pby(j.origin).fullAccess?'full':askDelivery('task')});
 pendingSteer={inline:true};
 rpc('steer',{id:job,pid:j.origin,turnId:turn,queue:mode==='Queue',body,files});
};
function addProject(attach=false){
 folder='';popup(attach?'Connect Git repository':'Add project',(attach?'':'<label>Project name<input id="name" maxlength="55" required></label>')+'<p id="location" class="sub">Select a Git root with at least one commit.</p>'+action('pick',icon('folder')+' Choose folder','alt clickable'),'The board matches existing Codex sessions by working folder. Adding a project starts no agents.',attach?'Connect':'Add project',attach?'attach':'add');
}
const modelMenu=p=>opts([['','Automatic'],...(fleet.models||[]).map(x=>[x.id,x.id])],p.model);
function choices(p,manual=false){
 return budgetLine('budget',p.budget)+(manual?manualFields('custom',p):'')+
 '<p class="sub">The manager proposes assignments. Studio applies the budget to each task using complexity and dependencies.</p>';
}
const num=(id,label,v,min,max)=>'<label>'+label+'<input required type="number" min="'+min+'" max="'+max+'" id="'+id+'" value="'+v+'"></label>';
const checkbox=(id,label,v)=>'<label class="tick"><input type="checkbox" id="'+id+'" '+(v?'checked':'')+'>'+label+'</label>';
const val=id=>$(id)?.value||'';
const values=()=>({...($('formModel')?askOverrides('form'):{}),...($('budget')?{model:'',...budgetValues('budget')} :{}),...($('customModel')?manualValues('custom'):{})});
function settings(scope='all'){
 settingScope=scope;const p=pby(scope),v=p?.settings||data.preferences;
 popup('Settings','<label>Scope<select id="scope">'+opts([['all','Studio defaults'],...data.projects.map(p=>[p.id,'Project · '+p.name])],scope)+'</select></label>'+
 '<p class="sub">Studio Board 0.8.3 · '+esc(updateStatus)+'</p>'+autonomyLine('autonomy',v.autonomy)+'<div class="micro">Ask defaults</div>'+askControls('form',v)+'<div class="micro">Delegate defaults</div>'+choices(v)+'<div class="row">'+num('cap','Specialists',v.cap,1,5)+num('limit','Parallel turns',v.limit,1,6)+num('minutes','Minutes / turn or autonomous idle check',v.minutes,1,90)+'</div>'+
 checkbox('reuse','Use relevant past results from the same role',v.reuse)+
 '<details><summary>Memory and recovery</summary>'+num('retention','Local knowledge snapshots to keep',v.retention,1,90)+'</details>'+
 (!p?'<details open><summary>Studio and Windows</summary><label>Kanban columns, separated by commas<input id="columns" value="'+esc(v.columns.join(', '))+'"></label>'+checkbox('background','Keep working in the tray after closing',v.background)+checkbox('notify','Windows notifications for task results',v.notifications)+checkbox('startup','Launch at Windows sign-in',startup)+'</details>':
 '<details open><summary>Repository and tests</summary><p class="sub">'+esc(p.path||'Brief-only project')+'</p>'+(p.path?checkbox('writes','Enable implementation in sparse worktrees',v.writes)+'<div class="row"><label>Target branch<input id="gitTarget" placeholder="main" value="'+esc(v.target)+'"></label><label>Editable folders<input id="sparse" placeholder="src, tests" value="'+esc(v.sparse)+'"></label></div><p class="sub">Use @root for top-level files. Separate folders with commas. Edit with approval holds every merge. Review risky changes holds flagged edits. Single specialists can still use automatic merge.</p>'+checkbox('fullTest','Expand to a full checkout for tests (uses extra disk)',v.fullTest)+'<label>Test executable and arguments as a JSON array<input id="test" placeholder=\'["node","--test"]\' value="'+esc(v.test)+'"></label><label>Availability<select id="availability">'+options(['reserved','available','scheduled','request'],v.availability)+'</select></label><div class="row"><label>From<input type="time" required id="start" value="'+v.start+'"></label><label>Until<input type="time" required id="end" value="'+v.end+'"></label>'+num('retries','Retries',v.retries,0,3)+'</div><div class="row days">'+['Su','Mo','Tu','We','Th','Fr','Sa'].map((s,i)=>checkbox('day'+i,s,v.days.includes(i))).join('')+'</div><p class="sub">Tests run as your Windows user, including code changed by the agent. Use trusted projects only.</p>'+vmSettings(v):p.id!=='lab'?action('connect','Connect Git repository','link'):'')+'</details>'+action('reset','Reset project overrides','link'))+
 '<details><summary>Task and agent overrides</summary>'+data.jobs.filter(j=>(!p||j.origin===p.id)&&['paused','queued','waiting'].includes(j.status)).map(j=>btn('adjust',j.id,esc(j.role+' · '+j.title),'link')).join('')+'<p class="sub">Pause a running task before changing its model.</p></details>',
 'Supervised mode asks before specialists start. All delegated goals need final acceptance. Only implementation tasks may edit files.','Save settings','settings');
 $('scope').onchange=()=>settings(val('scope'));
}
function reviewCommand(pid,message,from,id,restore=null){
 if(!pby(pid))return notify('Choose a project first.');
 const text=restore?message.body:StudioUI.goalCommand(message.body);
 const files=message.files.slice();
 newTask('goal',text||'',{origin:pid,title:'',role:''});
 goalSource={from,id,pid,original:message.body};
 goalRecovery=restore;
 $('kind').disabled=$('pid').disabled=true;
 $('modalTitle').textContent=restore?'Review saved goal':'Review team goal';
 $('submit').textContent='Delegate to team';
 uploads.set('dialog',files);
}
function checkRow(c={}){
 return '<div class="goalRow" data-id="'+esc(c.id||'')+'"><div class="between">'+
  '<strong>'+esc(c.id||'Check')+'</strong>'+
  (c.id?'<select aria-label="Outcome for '+esc(c.id)+'">'+opts(StudioUI.outcomes.map(x=>[x,x[0].toUpperCase()+x.slice(1)]),c.outcome)+'</select>':'')+
  '<button type="button" class="link" data-remove-check>Remove</button></div>'+
  '<label>Requirement<textarea rows="2" maxlength="5000">'+esc(c.requirement)+'</textarea></label>'+
  '<label>Expected evidence<input maxlength="500" value="'+esc(c.expectedEvidence||'Direct observation or test result for this check')+'"></label></div>';
}
function showChecks(box,goal){
 box.innerHTML='<label>Constraints<textarea rows="2" maxlength="5000" placeholder="Limits from the request">'+esc(goal.constraints)+'</textarea></label>'+
  '<div class="goalRows">'+goal.criteria.map(checkRow).join('')+'</div><button type="button" class="link" data-add-check>+ Add check</button>';
 const rows=box.querySelector('.goalRows');
 const controls=()=>{
  box.querySelector('[data-add-check]').disabled=rows.children.length>=StudioUI.maxCriteria;
  for(const [index,row] of [...rows.children].entries()){
   row.querySelector('[data-remove-check]').disabled=rows.children.length===1;
   if(!row.dataset.id)row.querySelector('strong').textContent=goal.revision?'New check':'Check '+(index+1);
  }
 };
 controls();
 box.onclick=e=>{
  if(e.target.hasAttribute('data-remove-check'))e.target.closest('.goalRow').remove();
  else if(e.target.hasAttribute('data-add-check')){
   rows.insertAdjacentHTML('beforeend',checkRow());
   rows.lastElementChild.querySelector('textarea').focus();
  }else return;
  box.dataset.edited='yes';controls();
 };
 box.oninput=e=>{
  box.dataset.edited='yes';
  const row=e.target.closest('.goalRow'),select=row?.querySelector('select');
  if(!select||e.target===select)return;
  const old=goal.criteria.find(c=>c.id===row.dataset.id);
  select.disabled=old.requirement!==row.querySelector('textarea').value.trim()||old.expectedEvidence!==row.querySelector('input').value.trim();
  select.value=select.disabled?'unknown':old.outcome;
 };
}
function checkValues(box){
 return {constraints:box.querySelector('textarea').value,criteria:[...box.querySelectorAll('.goalRow')].map(row=>({
  id:row.dataset.id||undefined,requirement:row.querySelector('textarea').value,
  expectedEvidence:row.querySelector('input').value,outcome:row.querySelector('select')?.value
 }))};
}
function previewChecks(){
 const panel=$('goalPreview'),box=$('goalFields'),brief=$('brief');
 let source;
 function update(){
  const request=StudioUI.goalCommand(brief.value)??brief.value.trim();
  $('redraft').hidden=!box.dataset.edited||source===request;
  panel.querySelector('summary').textContent=$('redraft').hidden?'Goal checks · optional':'Goal checks · brief changed, keeping your edits';
  if(!panel.open||box.dataset.edited)return;
  source=request;
  if(request)showChecks(box,StudioUI.draftGoal(request));
  else box.innerHTML='<p class="sub">Enter a brief to preview checks.</p>';
 }
 $('redraft').onclick=()=>{delete box.dataset.edited;update()};
 panel.ontoggle=update;
 brief.addEventListener('input',update);
}
let goalVersion;
function editChecks(j){
 const goal=StudioUI.readGoal(j);
 if(!goal||j.archived)return;
 goalVersion={id:j.id,pid:j.origin,revision:goal.revision};
 popup('Goal checks','<p class="sub">'+esc(goal.owner)+' · Revision '+goal.revision+'</p>'+
  '<details><summary>Original request</summary><p class="text">'+esc(goal.request)+'</p></details>'+
  '<p class="sub">Outcomes are recorded manually. Changing a check or its expected evidence resets that outcome to unknown.</p><div id="goalFields"></div>',
  'Changes apply to future turns. Saving does not restart work or change approval.','Save checks','goalChecks');
 showChecks($('goalFields'),goal);
}
function newTask(kind='goal',text='',j=null,from='',reply=''){
 if(!data.projects.length)return manageProjects();
 dialogDock='';goalRecovery=null;goalSource=null;
 const k=j?.origin||current(),p=pby(k);formFrom=from;replyTo=reply;
 const title=reply?'Continue saved chat':from?'Hand off work':'New assignment';
 popup(title,'<div class="row"><label>Project<select id="pid" '+(reply||from?'disabled':'')+'>'+projectOptions(k)+'</select></label><label>Route<select id="kind" '+(reply||from?'disabled':'')+'>'+opts([['goal','Delegate a goal'],['ask','Ask Director'],['custom','Single specialist']],kind)+'</select></label></div>'+
 '<div id="workmode"></div><label id="who">Specialist role<input id="role" maxlength="52" value="'+esc(!from&&j?j.role:'')+'" placeholder="Define any role"></label>'+
 '<label>Title <small>· optional</small><input id="title" maxlength="110" value="'+esc(j&&!reply&&!from?j.title:'')+'"></label>'+
 '<label>Brief<textarea required rows="3" maxlength="5000" id="brief" placeholder="What should be delivered?">'+esc(text)+'</textarea></label>'+
 '<details id="goalPreview"><summary>Goal checks · optional</summary><p class="sub">Drafted from your brief for the Studio Director. Adjust any check before delegating.</p><button type="button" id="redraft" class="link" hidden>Brief changed · replace edits with a new draft</button><div id="goalFields"></div></details>'+
 '<div class="row"><label>Priority<select id="priority">'+opts([[0,'Low'],[1,'Normal'],[2,'High']],1)+'</select></label><div id="capBox"></div></div><details open><summary>Reasoning and model</summary><div id="choices"></div></details>','','Start','new');
 previewChecks();
 function change(){
  $('goalPreview').hidden=val('kind')!=='goal';
  const id=val('pid'),v=pby(id).settings;
  $('choices').innerHTML=val('kind')==='ask'?askControls('form',{...(askDrafts.get(id)||v),askAccess:baseline(pby(id))},pby(id)):choices({...v,budget:drafts.get(id)??v.budget},val('kind')==='custom');
  $('choices').previousElementSibling.textContent=val('kind')==='ask'?'Model, reasoning and access':'Reasoning';
  $('capBox').innerHTML=num('cap','Max specialists',v.cap,1,5);terms();
 }
 function terms(){
  const goal=val('kind')==='goal',project=pby(val('pid')),v=project.settings,can=!reply&&val('kind')!=='ask';
  const box=$('workmode');
  box.hidden=!can;
  const k=val('pid')+val('kind');
  if(k!==box.dataset.mode){
    box.dataset.mode=k;
    box.innerHTML=can?accessMenu('delivery',project,goal?baseline(project,true):'read',!goal)+
      (v.writes&&!project.fullAccess?'<p class="sub">'+esc(v.sparse)+' → '+esc(v.target)+' · tests '+esc(v.availability)+'</p>':''):'';
  }
  $('capBox').hidden=!goal;$('who').hidden=val('kind')!=='custom';$('role').required=!$('who').hidden;
  $('terms').textContent=project.runtime?.enabled?'Autonomous · All roles can run commands and access files and network without approval. Uses your Codex allowance.':(goal?'Director → manager → specialists → review. Up to '+(Number(val('cap'))+4)+' initial turns. ':'One Codex turn. ')+(val('delivery')==='full'||val('formAccess')==='full'?'Direct project edits and commands without approval. ':[val('delivery'),val('formAccess')].includes('guarded')?'Routine edits merge after checks. Flagged changes require approval. ':['goal','intermediate','milestone'].includes(val('delivery'))||val('formAccess')==='edit'?'Approved folders only. Tests run as you. ':val('delivery')==='chat'||val('formAccess')==='chat'?'Conversation history only. ':'Read-only. ')+'Uses your Codex allowance.';
 }
 $('workmode').onchange=terms;$('kind').onchange=change;$('choices').onchange=terms;$('pid').onchange=change;$('capBox').oninput=terms;change();$('brief').focus();
}

function search(){
 popup('Search the studio','<input id="query" type="search" placeholder="Tasks, results, notes, messages or sessions"><div id="hits"></div>');
 $('query').oninput=()=>{
  const q=val('query').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const items=[...data.jobs.filter(j=>!j.archived).map(j=>[j.title,[j.title,j.role,j.brief,j.result,j.latest,j.packet,pby(j.pid)?.name].join(' '),j.id]),...data.memory.map(n=>['Memory · '+pby(n.pid).name,n.body]),...fleet.tasks.filter(t=>!t.job).map(t=>[t.title,t.title+' '+(t.note||''),null,t.chat]),...data.events.filter(e=>e.kind==='note'&&!jby(e.job)?.archived).map(e=>['MCP note',e.body,e.job])];
  $('hits').innerHTML=items.filter(x=>q.every(w=>x[1].toLocaleLowerCase().includes(w))).slice(0,40).map(([title,body,id,chat])=>'<article class="message panel">'+(id?jobTag(jby(id),title):esc(title)+chatLink(chat))+'<p class="sub">'+esc(body.slice(0,240))+'</p></article>').join('')||'<p class="sub">No matches</p>';
 };$('query').oninput();$('query').focus();
}
function submitEditor(e){
 e.preventDefault();$('submit').disabled=true;
 if(mode==='goalChecks')return rpc('revise',{id:goalVersion.id,pid:goalVersion.pid,goalEdit:{revision:goalVersion.revision,...checkValues($('goalFields'))}});
 if(mode==='automation')return rpc('automation',{...runtimeDialog,path:val('runtimeFolder'),confirmed:!!$('hostConsent')?.checked});
 if(mode==='gitPermissions')return rpc('gitPermissions',{...gitDialog,save:true,branches:$('gitBranches').checked,commits:$('gitCommits').checked,push:!!$('gitPush')?.checked,account:$('gitAccount')?.value.trim()||''});
 if(mode==='guestBind'){
  if(val('guestA')===val('guestB'))return notify('Choose two different VMs.');
  return rpc('guestBind',{pid:guestProject,A:val('guestA'),B:val('guestB'),profile:val('guestProfile'),pin:+val('guestPin'),limit:+val('guestLimit'),timeout:+val('guestTimeout'),retention:+val('guestDays'),recovery:val('guestRecovery'),...Object.fromEntries(Object.keys(guestOptions).map(k=>[k,$('guest_'+k).checked]))});
 }
 if(mode==='modelLearning')return submitLearning();
 if(mode==='workOutcome')return rpc('workOutcome',{id:editing,pid:jby(editing).origin,extraFixes:+val('manualFixes'),outcome:val('workResult')});
 if(mode==='handoffWriter'||mode==='recoverGoal')return rpc(mode,reviewVersion);
 if(mode==='move')return rpc('move',{key:moving,pid:val('destination')});
 if(mode==='disconnect')return rpc('unpair');
 if(mode==='joinPair'||mode==='createPair'){
   if(!folder)return notify('Choose a private synced folder.');
   return rpc('pair',{join:mode==='joinPair',name:val('nickname'),code:val('pairCode')});
 }
 if(mode==='settings'){
   const v={...values(),autonomy:StudioUI.autonomyLevels[Number(val('autonomy'))-1][0],cap:+val('cap'),minutes:+val('minutes'),limit:+val('limit'),retention:+val('retention'),reuse:$('reuse').checked};
   if(settingScope==='all'){
     Object.assign(v,{background:$('background').checked,notifications:$('notify').checked,columns:val('columns').split(',').map(x=>x.trim())});
     if(startup!==$('startup').checked)rpc('startup',{enabled:$('startup').checked});
   }else{
     if($('test'))Object.assign(v,{vmScript:val('vmScript').trim(),vmCheck:val('vmCheck').trim(),vmRun:val('vmRun').trim(),vmSimulate:val('vmSimulate').trim(),vmAuto:$('vmAuto').checked,writes:$('writes').checked,target:val('gitTarget').trim(),sparse:val('sparse').trim(),fullTest:$('fullTest').checked,test:val('test').trim(),availability:val('availability'),start:val('start'),end:val('end'),retries:+val('retries'),days:[0,1,2,3,4,5,6].filter(i=>$('day'+i).checked)});
     for(const k in v)if(k!=='autonomy'&&JSON.stringify(v[k])===JSON.stringify(data.preferences[k]))delete v[k];
   }
   return rpc('settings',{pid:settingScope,values:v});
 }
 if(mode==='adjust')return rpc('adjust',{...overrideTask,values:{...($('agentBudget')?budgetValues('agentBudget'):{}),...manualValues('agent')}});
 if(mode==='add')return rpc('add',{name:val('name'),folder});
 if(mode==='attach')return rpc('attach',{pid:settingScope,folder});
 if(mode==='pilot')return rpc('pilot');
 if(mode==='relay')return rpc('relay',{id:editing,pid:val('destination'),body:val('excerpt')});
 if(mode==='note')return rpc('remember',{pid:current(),body:val('note')});
 if(mode==='restore')return rpc('restore',{pid:current(),name:val('snap')});
 if(mode==='priority')return rpc(mode,{id:editing,priority:+val('level')});
 if(mode==='cancel')return rpc(mode,{id:editing});
 if(mode==='contact'){
  const message=uploads.fields('contactReply');
  if(!message||!message.body){$('submit').disabled=false;return}
  return sendContact(contactTarget,message);
 }
 const entry={revise:'feedback',steer:'guideText',new:'brief'}[mode];
 const message=entry?uploads.fields(entry):null;
 if(entry&&!message){$('submit').disabled=false;return}
 if(mode==='revise')return rpc('revise',{...reviewVersion,...message,values:{...($('revisionBudget')?budgetValues('revisionBudget'):{}),...manualValues('revision')}});
 if(mode==='merge')return rpc('approve',reviewVersion);
 if(mode==='steer'){
   pendingSteer={dialog:true};return rpc('steer',{...steering,...message});
 }
 if(mode==='new'&&changingAccess){$('submit').disabled=false;return}
 if(mode==='new'&&StudioUI.goalCommand(message.body)!==null){
  if(val('kind')!=='goal'||formFrom||replyTo)return reviewCommand(val('pid'),message,'form');
  message.body=StudioUI.goalCommand(message.body);
  if(!message.body)return notify('Describe the goal to delegate.');
 }
 if(mode==='new'){
  const goalDraft=val('kind')==='goal'&&$('goalFields').dataset.edited?checkValues($('goalFields')):undefined;
  return rpc('new',{...(goalDraft?{goalDraft}:{}),recovery:goalRecovery,fresh:false,delivery:val('delivery')||askDelivery('form'),pid:val('pid'),kind:val('kind'),title:val('title'),role:val('role'),brief:message.body,files:message.files,priority:+val('priority'),overrides:{...values(),cap:+val('cap')},source:formFrom,follow:replyTo});
 }
 $('modal').close();
}
$('editor').onsubmit=submitEditor;
$('compose').onsubmit=e=>{
 e.preventDefault();if(pendingSteer||pendingReply||lastSent)return;
 const message=uploads.fields('request');if(!message?.body)return;
 const k=val('target'),intent=val('intent'),liveJob=!['fresh','desktop'].includes(intent)?runningAsk(k):null;
 if($('send').disabled)return;
 const command=StudioUI.goalCommand(message.body);
 if(pby(k)?.runtime?.enabled&&intent!=='desktop'&&!liveJob&&(intent==='goal'||command!==null)){
   const brief=command??message.body;
   if(!brief)return notify('Describe the goal to delegate.');
   lastSent=message.body;
   rpc('new',{kind:'goal',pid:k,brief,files:message.files,delivery:'full',overrides:budgetValues('chatBudget')});
   drawDock();return;
 }
 if(command!==null)return reviewCommand(k,message,'dock');
 if(intent==='desktop'){
   const prior=latestAsk(k);if(!prior)return notify('Choose a saved Director chat.');
   lastSent=message.body;
   rpc('new',{kind:'ask',pid:k,brief:message.body,files:message.files,follow:prior.id,thread:prior.thread,share:true,desktop:true,delivery:'read',overrides:{askAccess:'read'}});
   drawDock();return;
 }
 if(intent==='ask'&&pendingMessage(k))return;
 if(steerTarget&&intent!=='fresh'&&(!liveJob||steerTarget.id!==liveJob.id||steerTarget.turnId&&steerTarget.turnId!==liveJob.turnId)){
   steerTarget=null;notify('That turn has ended. Review the draft and send again to continue.');return;
 }
 if(liveJob){
   pendingSteer={pid:k,body:val('request')};
   rpc('steer',{id:liveJob.id,pid:k,turnId:liveJob.turnId,queue:liveJob.status!=='running',...message});drawDock();return;
 }
 if(intent==='goal'){
   newTask('goal',val('request'));dialogDock=k;
   uploads.set('dialog',message.files.slice());return;
 }
 const prior=intent==='ask'?latestAsk(k):null;
 if(intent==='ask'&&retryTargets.has(k)&&prior?.id!==retryTargets.get(k))return notify('That chat is no longer available. Restore it before retrying.');
 lastSent=message.body;rpc('new',{kind:'ask',pid:k,brief:lastSent,files:message.files,follow:prior?.id,thread:prior?.thread,share:!!prior&&!$('shareRow').hidden&&$('shareChat').checked,overrides:askOverrides('chat'),delivery:askDelivery('chat'),fresh:intent==='fresh'});drawDock();
};
$('intent').onchange=()=>{retryTargets.delete(dockPid);steerTarget=null;drawDock()};
$('target').onchange=()=>{lastChat='';pid=val('target');filter='all';render()};
function showTask(id){
 if(!jby(id))return;
 if(document.body.classList.contains('chatFull'))$('chatExpand').click();
 if($('modal').open)$('modal').close();opened=id;drawInspect();
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.form&&b.type==='submit')return;
 const a=b.dataset,k=a.act;
 if(a.goalChecks)return editChecks(jby(a.goalChecks));
 if(k==='manageProjects')return manageProjects();
 if(a.archiveproject||a.restoreproject){
  b.disabled=true;
  return rpc('projectArchive',{pid:a.archiveproject||a.restoreproject,hide:!!a.archiveproject});
 }
 if(a.agentaccess)return showAgentAccess(pby(a.agentaccess));
 if(a.probe&&runtimeDialog?.pid===a.probe){
  b.disabled=true;$('probeResult').textContent='Checking Codex permissions…';
  return rpc('probeAccess',{pid:a.probe,expected:runtimeDialog.expected});
 }
 if(a.economy)return learningSettings(pby(a.economy));
 if(a.outcome)return rateWork(jby(a.outcome));
 if(a.acceptresult){
  const j=jby(a.acceptresult);
  return rpc('workOutcome',{id:j.id,pid:j.origin,extraFixes:j.extraFixes||0,outcome:'usable'});
 }
 if(a.file&&a.owner)return rpc('attachment',{id:a.owner,file:a.file});
 if(a.suggest!=null)return fillTask(b.textContent);
 if(a.hint!=null)return fillReply(hints[Number(a.hint)]);
 if(k==='archived'||k==='recent'){archivedView=k==='archived';render();return}
 if(a.archive||a.restorejob)return rpc('archive',{id:a.archive||a.restorejob,hide:!!a.archive});
 if(a.hidechat||a.unhide)return rpc('archive',{key:a.hidechat||a.unhide,hide:!!a.hidechat});
 if(a.handoff){
  const j=jby(a.handoff);if(!j?.canHandoff)return;
  reviewVersion={id:j.id,pid:j.origin,thread:j.thread};
  return popup('Send this request via Desktop?', '<p>Send the original request, saved guidance and attachments to the same chat. This replaces local retries.</p>','Desktop will use its own model, tools and permissions.','Send via Desktop','handoffWriter');
 }
 if(a.recoverGoal){
  const j=jby(a.recoverGoal);
  if(!j?.canRecover)return notify('This request changed. Check its current status.');
  reviewVersion={id:j.id,pid:j.origin,thread:j.thread};
  const local=j.retryAt||j.bridge==='desktop';
  const detail=local?'Stop the unsent request and review it as a team goal.':'Check Desktop for this message and withdraw it if it is still queued. If it has started, Studio Board will leave it alone.';
  return popup('Recover for delegation?', '<p>'+detail+'</p><p class="sub">'+esc(j.brief.slice(0,400))+'</p>',
   'Your brief, guidance and files stay saved. No work starts until you select Delegate to team.',local?'Save and review':'Check and recover','recoverGoal');
 }
 if(a.reviewGoal){
  const j=jby(a.reviewGoal);
  if(j?.bridge==='goalReview')rpc('attachment',{goalReview:true,id:j.id,pid:j.origin,thread:j.thread});
  return;
 }
 if(a.contact)return contactAgent(jby(a.contact));
 if(a.contactopen)return showTask(a.contactopen);
 if(a.withdraw)return rpc('withdraw',{id:a.withdraw});
 if(a.freshdraft){
   if(val('request').trim()||uploads.get(dockFiles(dockPid)).length)return notify('Keep or clear your current draft before restoring another message.');
   const j=jby(a.freshdraft);
   if(!j||j.origin!==dockPid||lastSent||pendingSteer||pendingReply)return;
   if(!j.thread||!j.saved||j.archived||runningAsk(dockPid))return notify('Wait until this chat is idle before retrying.');
   retryTargets.set(dockPid,j.id);$('intent').value='ask';steerTarget=null;drawDock();fillReply(j.brief);
   if(j.attachments?.length)rpc('attachment',{id:j.id,restore:true});
   if(!$('shareRow').hidden&&!$('shareChat').checked)$('shareChat').focus();return;
 }
 if(a.steer){
  const j=jby(a.steer);steering={id:j.id,pid:j.origin,turnId:j.turnId,queue:j.status!=='running'};
  return popup((steering.queue?'Queue guidance · ':'Steer ')+j.role,'<p class="sub">'+esc(j.title)+'</p><label>Guidance<textarea id="guideText" rows="5" maxlength="5000" required></textarea></label>',steering.queue?'Included in this assignment’s next turn.':'Appends guidance to this active turn. No new chat or model change.',steering.queue?'Queue':'Steer','steer');
 }
 if(a.seecheck){pid=a.seecheck;tab='tests';opened='';$('inspect').hidden=true;render();return}
 if(a.revise||a.merge){
  const j=jby(a.revise||a.merge);
  reviewVersion={id:j.id,attempt:j.attempt,commit:JSON.parse(j.changes||'null')?.commit};
  if(a.revise)return popup('Request changes','<label>What should change?<textarea id="feedback" rows="6" required maxlength="5000" placeholder="Describe the correction and what to keep."></textarea></label>'+(j.phase==='ask'?'':budgetLine('revisionBudget',nextSettings(j)?.budget??taskPolicy(j).budget))+manualFields('revision',nextSettings(j)||taskPolicy(j)),
   reviewVersion.commit?'Revise the same branch, rerun tests and return for approval.':j.phase==='wrap'?'The Director will revise the report for your review. This does not start new implementation work.':'The manager will revise the plan before assignments start.','Send for revision','revise');
 }
 if(a.merge){
  editing=a.merge;const c=JSON.parse(jby(editing).changes);
  return popup('Merge tested '+esc(c.kind)+' change?', '<p class="sub">'+esc(c.commit.slice(0,12))+' → '+esc(c.target)+'</p><pre class="patch">'+esc(c.stats+'\n'+c.patch)+'</pre>',(c.truncated?'Preview truncated. Review the full diff in Git. ':'')+'Fast-forward the local branch and release the clean worktree.','Approve merge','merge');
 }
 if(a.recheckgit)return rpc('recheckGit',{id:a.recheckgit});
 if(a.usemain){const j=jby(a.usemain);pid=j.origin;retryTargets.delete(pid);$('intent').value='ask';return rpc('selectDirector',{pid,id:j.id})}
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
 if(a.configure){
   if(b.closest('#accessPop'))return startSetup(a.configure,'dock');
   if(b.closest('#replyBox'))return startSetup(a.configure,'task');
   if(b.closest('#fields')&&mode==='new')return startSetup(a.configure,'form');
   return settings(a.configure);
  }
 for(const vmMode of ['workers','simulate','dispatch'])if(a[vmMode])return rpc('check',{pid:a[vmMode],vmMode});
 if(a.gitsettings)return rpc('gitPermissions',{pid:a.gitsettings});
 if(a.guestsetup)return rpc('guestList',{pid:a.guestsetup});
 if(a.guestacceptance)return rpc('guestAcceptance',{pid:a.guestacceptance,grantId:guestPair(a.guestacceptance).id});
 if(a.gueststop)return rpc('guestBind',{pid:a.gueststop,stop:true});
 if(a.guestremove)return rpc('guestBind',{pid:a.guestremove,remove:true});
 if(a.guestevidence)return rpc('guestEvidence',{id:a.guestevidence});
 if(a.guestaction&&data.guesthouse){
  const [pid,slot,action]=a.guestaction.split('/');
  return rpc('guestAction',{pid,grantId:guestPair(pid).id,slot,action});
 }
 if(a.check)return rpc('check',{pid:a.check});
 if(a.stoptest||a.runtest)return rpc('testAction',{id:a.stoptest||a.runtest,action:a.stoptest?'cancel':'run'});
 if(a.relay){
   const j=jby(a.relay);editing=j.id;
   const choices=data.projects.filter(p=>p.id!==j.origin).map(p=>[p.id,p.name]);
   return popup('Share an approved excerpt','<p class="sub">From '+esc(pby(j.origin).name)+' · '+esc(j.role)+'</p><label>Destination project<select required id="destination"><option value="">Choose a project</option>'+opts(choices,'')+'</select></label><label>Review and edit this excerpt<textarea id="excerpt" required rows="8" maxlength="6000">'+esc((j.packet||j.result||'').slice(0,6000))+'</textarea></label>','Only this text enters the other project’s approved memory. Check it for sensitive information.','Share excerpt','relay');
 }
 if(a.priority){editing=a.priority;return popup('Change priority','<select id="level">'+opts([[0,'Low'],[1,'Normal'],[2,'High']],jby(editing).priority)+'</select>','Applies to this assignment and its team.','Save','priority')}
 if(a.cancel){editing=a.cancel;return popup('Stop this assignment?','<p class="text desc">'+esc(jby(editing).title)+'</p>','Stops unfinished children. Completed results remain available.','Confirm','cancel')}
 if(a.adjust)return overrideDialog(jby(a.adjust));
 if(a.specialist!==undefined)return overrideDialog(jby(opened),Number(a.specialist));
 if(a.reuse||a.forward||a.reply){const j=jby(a.reuse||a.forward||a.reply);return newTask((a.reuse||a.reply)&&direct(j)?j.phase==='ask'?'ask':'goal':'custom',a.reuse?j.brief:'',j,a.forward||'',a.reply||'')}
 for(const type of ['pause','resume','approve','retryWriter','cancelWriter'])if(a[type])return rpc(type,{id:a[type],attempt:jby(a[type])?.attempt});
 if(k==='close'){opened='';$('inspect').hidden=true;return}
 if(k==='float')return $('inspect').classList.toggle('floating');
 if(k==='fold'){
  if(tab==='network'&&matchMedia('(max-width:980px)').matches){
   document.body.classList.remove('folded');document.body.classList.toggle('mapChat');return;
  }
  return document.body.classList.toggle('folded');
 }
 if(k==='dismiss')return $('modal').close();
 if(k==='pick')return rpc('pick');
 if(k==='add')return addProject();
 if(k==='connect')return addProject(true);
 if(k==='new')return newTask();
 if(k==='settings')return settings(pid);
 if(k==='reset')return rpc('settings',{pid:settingScope,values:{}});
 if(k==='search')return search();
 if(k==='note')return popup('Project memory','<label>Knowledge approved for '+esc(pby(current()).name)+'<textarea rows="6" required maxlength="8000" id="note"></textarea></label>','Available to future agents in this project. Omit credentials.','Save note','note');
 if(k==='backups'){const files=pby(current()).snapshots;return popup('Knowledge snapshots','<div class="row wrap">'+action('backup','Back up now','clickable')+action('exportNotes','Export JSON')+action('importNotes','Import JSON')+'</div>'+(files.length?'<label>Recover missing records<select id="snap">'+opts(files.map(f=>[f,new Date(+f.slice(0,13)).toLocaleString()]),files[0])+'</select></label>':''),'Restore merges missing notes and preserves current records. Snapshots are local.',files.length?'Restore':'','restore')}
 if(['backup','importNotes','exportNotes'].includes(k))return rpc(k,{pid:current()});
 if(k==='pilot')return popup('Test an MCP handoff','<p class="text desc">Game design sends a timing rule to QA, which checks four boundaries.</p>','Two real Codex turns in QA Playground. No game files are required.','Run test','pilot');
 if(k)extraAction(k);
});
document.addEventListener('change',e=>{if(e.target.id==='taskShare'){const thread=jby(opened)?.thread;sharedChoices.set(thread,e.target.checked);if($('shareChat').dataset.chat===thread){$('shareChat').checked=e.target.checked;updateIntent()}return}if(e.target.id==='memoryProject'){pid=e.target.value;render()}});
document.addEventListener('dragstart',e=>{const k=e.target.closest('.kcard');if(k){drag=k.dataset.task;e.dataTransfer.setData('text/plain',drag)}});
document.addEventListener('dragover',e=>{if(drag&&e.target.closest('.lane'))e.preventDefault()});
document.addEventListener('drop',e=>{const lane=e.target.closest('.lane');if(drag&&lane){e.preventDefault();rpc('lane',{id:drag,lane:lane.dataset.lane});drag=''}});
document.addEventListener('dragend',()=>drag='');
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!document.querySelector('dialog[open],:popover-open')){
  if(opened){opened='';$('inspect').hidden=true}
  else if(tab==='network'){document.body.classList.remove('mapChat');teamMap.restore()}
 }
 if(e.ctrlKey&&e.key==='Enter'&&e.target===$('request'))$('compose').requestSubmit();
});
function notify(msg){pendingReply='';if($('replyText'))taskHints();pendingSteer=null;const box=$($('modal').open?'modalError':'toast');box.hidden=false;box.textContent=msg;$('submit').disabled=false;lastSent='';if(data.preferences)drawDock()}
$('new').innerHTML=icon('plus')+'New goal';$('search').innerHTML=icon('search')+'Search';$('addProject').innerHTML=icon('plus')+'Add project';
$('prefs').innerHTML=icon('settings')+'Settings';$('directorTitle').innerHTML=avatar('Studio Director')+'Director';$('fold').innerHTML=icon('down');
for(const b of document.querySelectorAll('[data-tab]'))b.innerHTML=icon(b.dataset.tab)+b.textContent;
window.chrome.webview.addEventListener('message',({data:m})=>{
 try{
  if(m.type==='automation'){
   if(mode==='automation'&&m.pid===runtimeDialog?.pid)$('modal').close();
   delete $('requestBudget').dataset.key;render();return;
  }
  if(m.type==='projectArchive'){
   if($('modal').open&&mode==='manageProjects'){
    manageProjects();
    const key=m.hide?'restoreproject':'archiveproject';
    $('fields').querySelector('[data-'+key+'="'+CSS.escape(m.pid)+'"]')?.focus({preventScroll:true});
   }else{
    $('toast').hidden=false;
    $('toast').innerHTML=(m.hide?'Project archived. ':'Project restored. ')+action('manageProjects','Manage projects','link');
    clearTimeout(window.noticeTimer);
    window.noticeTimer=setTimeout(()=>{$('toast').hidden=true},5500);
   }
   return;
  }
  if(m.type==='probeAccess')return probeResult(m);
  if(m.type==='problem'&&mode==='automation'&&$('modal').open){
   const button=$('fields').querySelector('[data-probe]');if(button)button.disabled=false;
  }
  if(m.type==='guestList')return chooseGuests(m);
  if(m.type==='gitPermissions')return showGitAccess(m);
  if(m.type==='guestBind'){if(mode==='guestBind')$('modal').close();render();return}
  if(m.type==='projectAccessFolder'&&changingAccess?.id===m.pid){
   if(m.folder)return rpc('projectAccess',{pid:m.pid,enabled:true,folder:m.folder});
   changingAccess=null;delete $('requestBudget').dataset.key;return render();
  }
  if(m.type==='projectAccess')return accessSaved(m);
  if(m.type==='accessSetup')return onAccessSetup(m);
  if(m.type==='folder'&&$('accessSetup').open)return inspectAccess(m.path);
  if(m.type==='problem'&&$('accessSetup').open){$('setupError').textContent=m.message;$('setupSave').disabled=$('setupFields').hidden;return}
  if(m.type==='goalDraft'){
    const j=jby(m.id);
    const recovering=$('modal').open&&mode==='recoverGoal'&&reviewVersion?.id===m.id;
    if(!j||j.bridge!=='goalReview'||j.thread!==m.thread||j.origin!==m.pid||($('modal').open&&!recovering)||m.recovered&&!recovering)return;
    return reviewCommand(m.pid,{body:m.brief,files:m.files},'saved',m.id,{id:m.id,thread:m.thread});
  }
  if(m.type==='attachment'){
   if(!m.restore)return StudioUI.saveAttachment(m.file);
   if(retryTargets.get(dockPid)===m.id&&!uploads.get(dockFiles(dockPid)).length)uploads.set(dockFiles(dockPid),m.files);
   return;
  }
  if(m.type==='startup'){startup=m.enabled;updateStatus=m.updates||updateStatus}
  if(m.type==='board'){
   data=StudioUI.projectView(m);available=m.cli;
   fleet=StudioUI.projectFleet(unfilteredFleet,data.archivedProjects);
   data.jobs=StudioUI.explainWaits(data.jobs,data.deps,data.checks);
   indexBoard();
   if(pid!=='all'&&!pby(pid)){pid='all';lastChat='';filter='all'}
   if(opened&&!jby(opened)){opened='';$('inspect').hidden=true}
   const answered=new Set();
   for(const j of data.jobs){
    if(!j.thread)continue;
    if(j.phase==='route'&&j.status==='review'&&writerBlocked(j)){
      const legacy=JSON.stringify([j.origin,j.thread,j.phase,j.brief]);
      if(answered.has(legacy))j.superseded=true;
      answered.add(legacy);
    }
    if(j.phase!=='ask')continue;
    const key=JSON.stringify([j.thread,j.brief]);
    if(j.bridge==='locked'&&answered.has(key))j.superseded=true;
    if(j.status==='completed')answered.add(key);
   }
   render();
  }
  if(m.type==='chatHistory'&&m.thread===latestAsk(dockPid)?.thread){
   historyByThread.set(m.thread,{turns:m.turns??historyByThread.get(m.thread)?.turns??[],offline:m.offline});
   drawDock();if(opened&&jby(opened)?.thread===m.thread)drawInspect();
  }
  if(m.type==='monitor'){
    unfilteredFleet=m;fleet=StudioUI.projectFleet(m,data.archivedProjects);if(data.preferences){if(tab==='live'||tab==='network')render();else{drawDock();if(opened)drawInspect()}}
    if($('deviceCards'))$('deviceCards').innerHTML=deviceCards();
  }
  if(m.type==='folder'&&$('location')){folder=m.path;$('location').textContent=m.path;if($('name')&&!val('name'))$('name').value=m.name}
  if(m.type==='syncFolder'&&$('sharing')){folder=m.path;$('sharing').textContent=m.path}
  if(m.type==='paired')showCode(m.code);
  if(m.type==='unpaired')$('modal').close();
  if(m.type==='moved'){if(pid!=='all')pid=fleet.tasks.find(t=>t.key===m.key)?.pid||'all';filter='all';$('modal').close();render()}
  if(m.type==='accepted'){
    if(mode==='contact'&&$('modal').open&&(m.action==='answerOwner'||m.contact)){
      $('modal').close();$('toast').hidden=true;render();return;
    }
    if(pendingReply&&(m.action==='new'||m.action==='steer'||m.action==='answerOwner')){
      const stay=opened===pendingReply;
      uploads.clear(taskFiles(pendingReply));
      followDrafts.delete(pendingReply);askDrafts.delete('task:'+pendingReply);drafts.delete('task:'+pendingReply);taskDrafts.delete(pendingReply);pendingReply='';pendingSteer=null;$('toast').hidden=true;
      if(stay&&m.focus)showTask(m.focus);
      if(stay&&$('replyText')){$('replyText').value='';taskHints()}
      render();return;
    }
    if(m.action==='withdraw'){render();return}
    if(m.action==='new'&&m.projectId){
      if(goalSource?.pid===m.projectId){
       const {from,id,original}=goalSource;
       if(from==='task'){taskDrafts.delete(id);uploads.clear(taskFiles(id));if(opened===id&&$('replyText'))$('replyText').value=''}
       if(from==='dock'&&dockPid===m.projectId&&val('request')===original){uploads.clear(dockFiles(dockPid));$('request').value='';steerTarget=null}
      }
      if(lastSent)uploads.clear(dockFiles(m.projectId));
      if(dialogDock&&$('modal').open&&mode==='new'&&m.projectId===dialogDock)uploads.clear(dockFiles(dialogDock));
      retryTargets.delete(m.projectId);drafts.delete(m.projectId);}
    if(m.action==='archive'){opened='';$('inspect').hidden=true;render();return}
    if(m.action==='steer'){
      if(pendingSteer?.pid)uploads.clear(dockFiles(pendingSteer.pid));
      if(pendingSteer?.dialog)$('modal').close();
      else if(pendingSteer?.pid===dockPid&&val('request')===pendingSteer.body){$('request').value='';steerTarget=null}
      else if(pendingSteer?.pid)draftTexts.delete(pendingSteer.pid);
      pendingSteer=null;$('toast').hidden=true;render();return;
    }
    if(m.action==='adjust'&&overrideTask.index===undefined){
      followDrafts.delete(overrideTask.id);
      const key='task:'+overrideTask.id,old=askDrafts.get(key);
      if(old)askDrafts.set(key,{...old,askModel:val('agentModel'),askEffort:val('agentEffort')});
      drafts.delete(key);
    }
    if(m.action==='settings'){drafts.clear();askDrafts.clear();delete $('requestBudget').dataset.key}
    if(m.action==='new'&&m.projectId){delete $('requestBudget').dataset.key}
    if(m.action==='chatEffort'){drawDock();if(opened)drawInspect();return}
    if(m.action==='relay'){tab='knowledge';$('inspect').hidden=true;opened=''}
    if(m.action==='add'&&newFor){moving=newFor;newFor='';return rpc('move',{key:moving,pid:m.projectId})}
    $('modal').close();$('toast').hidden=true;
    if(m.projectId){pid=m.projectId;filter='all';lastChat=''}
    if(m.focus){if(lastSent||val('request')===jby(m.focus)?.brief){$('request').value='';steerTarget=null;if(lastSent)$('intent').value='ask'}lastSent='';tab=jby(m.focus)?.phase==='route'?'network':'live';if(!direct(jby(m.focus)))showTask(m.focus);else{opened='';$('inspect').hidden=true}}
    render();
  }
  if(m.type==='notice'){$('toast').className='success';$('toast').hidden=false;$('toast').textContent=m.title+' · '+m.body;clearTimeout(window.noticeTimer);window.noticeTimer=setTimeout(()=>{$('toast').hidden=true;$('toast').className=''},4500)}
  if(m.type==='problem'){changingAccess=null;notify(m.message)}
  if(m.type==='disconnected'){available=false;notify(m.message)}
 }catch(e){notify('Display issue · '+e.message)}
});
// Owner controls for the local runtime. Keep this dialog independent of task
// forms so opening or checking access never submits or repeats an assignment.
let runtimeDialog=null;
function showAgentAccess(p){
 if(!p||p.id==='lab')return;
 if($('accessPop').matches(':popover-open'))$('accessPop').hidePopover();
 const r=p.runtime||{},active=!!r.enabled;
 runtimeDialog={pid:p.id,expected:r.id??null,enabled:!active};
 const last=data.events.find(e=>e.kind==='access'&&jby(e.job)?.origin===p.id);
 popup('Agent access · '+p.name,
  '<div class="agentAccess"><strong>'+icon('shield',17)+(active?'Autonomous':'Standard controls')+'</strong>'+
  '<p>Director, manager and specialists share one access level for new local work. Saved conversations and reporting lines stay in place.</p>'+
  (r.issue?'<p class="warning">'+esc(r.issue)+'</p>':'')+
  '<label>Working folder<input required id="runtimeFolder" '+(p.path||active?'readonly':'')+' value="'+esc(p.path||r.root||'')+'" placeholder="Local project path"></label>'+
  '<div class="projectDefaults"><span>Files and commands</span><b>'+(active?'Windows account access':'Per assignment')+'</b></div>'+
  '<div class="projectDefaults"><span>Shell network</span><b>'+(active?'On':'Off')+'</b></div>'+
  '<div class="projectDefaults"><span>Plans and completed goals</span><b>'+(active?'Automatic':'Project rules')+'</b></div>'+
  (last?'<small>Last session · '+esc(last.body)+'</small>':'')+
  (active?'<div class="row">'+btn('probe',p.id,'Check runtime','alt')+'</div><div id="probeResult" role="status">Checks the CLI without spending a model turn.</div>':
  '<label class="tick"><input required type="checkbox" id="hostConsent">Allow agents to use unrestricted files and network, including outside this folder, without command approvals.</label>')+'</div>',
  active?'Turning this off stops unfinished autonomous work. Changes already made remain on disk.':'Enabling this applies to new local turns, including follow-ups in existing chats. Pending work keeps its original access.',
  active?'Turn off autonomous mode':'Enable autonomous mode','automation');
}
function runtimeRow(p){
 if(p.id==='lab')return '';
 const r=p.runtime||{};
 return '<div class="projectDefaults"><span>Agent access</span><strong>'+esc(r.issue?'Needs attention':r.enabled?'Autonomous · Codex host':'Standard controls')+'</strong>'+
  btn('agentaccess',p.id,r.enabled?'Check or change':'Manage','link')+'</div>';
}
function probeResult(m){
 if(mode!=='automation'||!$('modal').open||m.pid!==runtimeDialog?.pid||m.expected!==runtimeDialog.expected||!$('probeResult'))return;
 const status=$('probeResult');
 status.textContent=m.result.detail;
 status.className=m.result.ok?'':'warning';
 $('fields').querySelector('[data-probe]').disabled=false;
}

rpc('sync');
