const device=id=>fleet.devices.find(d=>d.id===id);
const age=at=>{
 const s=Math.max(0,Math.floor((Date.now()-at)/1000));
 return !at?'Waiting':s<10?'Just now':s<60?s+'s ago':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':date(at);
};
function drawTask(t){
 const d=device(t.device),p=pby(t.pid),here=d.here,busy=live(t);
 const desc=[t.role||t.client,order!=='device'?d.name:'',t.action&&busy?t.action:''].filter(Boolean);
 if(!here&&!t.pid)desc.push('Remote');
 const picture=t.role?avatar(t.role):'<div class="origin '+(here?'':'away')+'">'+icon(here?'pc':'devices',19)+'</div>';
 const heading=t.job?'<button class="tasklink" data-task="'+t.job+'">'+esc(t.title)+'</button>':'<h3>'+esc(t.title)+'</h3>';
 return '<div class="taskrow '+(busy?'busy':'')+'">'+picture+'<div>'+heading+'<p class="sub">'+desc.map(esc).join(' · ')+'</p>'+
 '<div class="meta">'+meta(t)+(t.chat?chatLink(t.chat):'')+'</div>'+(t.note?'<p class="noteText" title="'+esc(t.note)+'">'+esc(t.note)+'</p>':'')+'</div><div>'+label(t.status)+'<time title="'+date(t.at)+'" data-at="'+t.at+'">'+age(t.at)+'</time>'+(!busy&&['completed','failed','interrupted','cancelled','passed','review'].includes(t.status)?btn(t.job?'archive':'hidechat',t.job||t.key,t.job?'Archive':'Hide','link smallAction'):'')+'</div>'+
 '<button class="filing '+(p?'':'unfiled')+'" data-move="'+t.key+'" title="Change project for '+esc(t.title)+'">'+icon('folder',15)+'<span>'+esc(p?.name||'Unassigned')+'</span>'+icon('down',13)+'</button></div>';
}
function renderLive(){
 const rows=fleet.tasks.filter(t=>pid==='all'||t.pid===pid);
 const busy=rows.filter(t=>['running','waiting','queued'].includes(t.status)),free=rows.filter(t=>!t.pid);
 const n=fleet.devices.filter(d=>!d.offline).length;
 $('subtitle').textContent=(fleet.scanning?'Looking for Codex sessions…':busy.length+' active · '+n+' '+(n===1?'PC':'PCs')+' · Last 24 hours')+(fleet.paired?' · Encrypted sharing on':' · Local only');

 if($('order')===document.activeElement)return;
 if(pid!=='all'&&filter==='free')filter='all';
 const entries=[['all','All',rows.length],['busy','Active',busy.length]];
 if(pid==='all')entries.push(['free','Unassigned',free.length]);
 let html='<div class="toolbar"><div class="row filters">'+entries.map(([k,v,c])=>'<button data-filter="'+k+'" aria-pressed="'+(k===filter)+'">'+v+' <b>'+c+'</b></button>').join('')+'</div>'+
 '<label class="row order">Group by<select id="order">'+opts([['device','Device'],['project','Project'],['recent','Latest activity']],order)+'</select></label></div>';
 const list=[...(filter==='busy'?busy:filter==='free'?free:rows)];
 list.sort((a,b)=>Number(live(b))-Number(live(a))||b.at-a.at);
 const groups=new Map();
 if(order==='device'&&pid==='all'&&filter==='all')for(const d of fleet.devices)groups.set(d.id,[]);
 for(const t of list){
   const k=order==='device'?t.device:order==='project'?t.pid:'latest';
   if(!groups.has(k))groups.set(k,[]);
   groups.get(k).push(t);
 }
 if(fleet.error||fleet.syncError)html+='<p class="warning">'+esc([fleet.error,fleet.syncError].filter(Boolean).join(' '))+'</p>';
 for(const [k,items] of groups){
  const d=order==='device'?device(k):null;
  const title=d?(d.name+(d.here&&d.name!=='This PC'?' · This PC':'')):order==='project'?pby(k)?.name||'Unassigned':'Latest activity';
  const extra=d?(d.offline?'Offline':d.here?fleet.scanning?'Checking…':fleet.error?'Check connection':'Local':age(d.at)):(items.length+' '+(items.length===1?'task':'tasks'));
  html+='<section class="panel livebox"><div class="between group"><div class="row">'+icon(d?'pc':order==='project'?'folder':'clock')+esc(title)+'<span class="sub">'+esc(extra)+'</span></div>'+
   (d?'<button class="link" data-act="devices">'+(fleet.paired?'Manage devices':'Connect another PC')+icon('arrow',14)+'</button>':'<button class="link" data-act="add">'+icon('plus',14)+'Add project</button>')+'</div>'+
   (items.length?items.map(drawTask).join(''):'<div class="help">'+(fleet.scanning?'Checking for Codex sessions…':'No recent tasks reported.')+'</div>')+'</section>';
 }
 if(!groups.size)html+='<div class="panel help"><h2>'+(filter==='busy'?'No active tasks':filter==='free'?'Everything is filed':'No recent tasks here')+'</h2><p>'+(pid!=='all'?'Assign a task from All projects or start one here.':'New activity will appear automatically.')+'</p><button class="clickable" data-project="all">All projects</button><button data-act="new" class="primary" '+(!available?'disabled':'')+'>New task</button></div>';
 html+='<p class="hint">Select a project name or Unassigned to move a task. Status for outside sessions is estimated from saved Codex events. <button class="link" data-act="guide">How to use</button></p>';
 $('body').innerHTML=html;
 $('order').onchange=e=>{order=e.target.value;e.target.blur();render()};
}
function popup(title,body,terms='',submit='',act='info'){
 mode=act;
 $('modalTitle').textContent=title;$('fields').innerHTML=body;$('terms').textContent=terms;
 $('modalError').hidden=true;$('submit').disabled=false;$('submit').hidden=!submit;$('submit').textContent=submit;
 document.querySelector('[data-act="dismiss"]').textContent=submit?'Cancel':'Close';
 if(['steer','revise','new','contact'].includes(act)){
  uploads.clear('dialog');
  uploads.mount($('fields').querySelector('textarea[maxlength="5000"]'),'dialog');
 }
 if(!$('modal').open)$('modal').showModal();
}
function moveDialog(key){
 const t=fleet.tasks.find(t=>t.key===key)||data.jobs.find(j=>j.key===key);
 if(!t)return;
 moving=key;
 const origin=pby(t.origin),managed=!!(t.job||t.origin&&t.brief);
 const options=data.projects.map(p=>[p.id,p.name]);
 if(!managed)options.unshift(['','Unassigned']);
 if(origin)options.push(['auto','Reset to '+origin.name]);
 popup('Move to project','<p class="text desc">'+esc(t.title)+'</p><label>Show under<select id="destination">'+opts(options,t.pid)+'</select></label><button type="button" class="link alt" data-act="newFor">'+icon('plus')+'Create a new project</button>',
 'This changes grouping on this PC only. '+(managed?'Files and MCP handoffs stay with '+origin.name+'.':'The Codex session continues where it started.'),'Save','move');
}
function guide(){
 const tips=[
 ['1   Find work','Live tasks refreshes automatically. Choose Active for work in progress. The last visible Codex update can appear on this PC. Stale means no new activity for three minutes.'],
 ['2   Organise projects','Choose Add project and select the root of a Git repository. Folder matching is automatic. Click Unassigned or the project on a task to move it. Choose Group by → Project to see all projects together.'],
 ['3   Delegate work','New goal starts a Director, a project manager and a bounded team. Monitor Network or Kanban. Check Inbox for approvals. Ask can create named specialists through the Studio Board API when you explicitly request them. Open saved chats in ChatGPT from a task.'],
 ['4   Implement a change','In project Settings enable sparse worktrees, choose the checked-out branch, editable folders, a test program and availability. Under New goal choose Single specialist and Implement task for an intermediate change. Goal and milestone merges wait in Inbox.'],
 ['5   Reply or steer','While the Director works, Ask becomes Steer. Select a suggestion to edit it before sending. A waiting team receives guidance only through its own task. Use Edit and retry for an older failed message.'],
 ['6   Archive old work','Choose Archive on a finished or failed task. Open History → Archived to restore it.'],
 ['7   See another Windows PC','Open Devices on both PCs and use a private synced folder. Leave Studio Board open on both. Remote tasks are view-only.']
 ];
 popup('How to use Studio Board','<div class="setup">'+tips.map(([a,b])=>'<div><b>'+a+'</b><p>'+b+'</p></div>').join('')+'</div>',
 'Only sessions visible to the local Codex CLI are detected. Unpaired devices and external ephemeral sessions may be missing.');
}
function deviceCards(){
 return fleet.devices.map(d=>'<div class="pc"><div class="between"><b class="row">'+icon('pc')+esc(d.name)+'</b><span class="label '+(d.offline?'offline':d.here&&fleet.error?'warn':'done')+'"><i class="dot"></i>'+(d.here?'This PC':d.offline?'Offline':'Connected')+'</span></div><p>'+fleet.tasks.filter(t=>t.device===d.id&&live(t)).length+' active · '+(d.at?'Last report '+date(d.at):'Waiting for a report')+'</p></div>').join('')+
 (fleet.syncError?'<p class="warning">'+esc(fleet.syncError)+'</p>':'');
}
function devices(){
 const controls=fleet.paired?'<div><b>Encrypted sharing is on</b><p>'+(fleet.devices.length===1?'Waiting for another PC. Use the same synced folder and pairing code on that PC.':'Each PC sends a status update about every 15 seconds. Folder sync can add delay.')+'</p></div><div class="row"><button type="button" data-act="reveal" class="clickable">Show pairing code</button><button type="button" data-act="disconnect" class="red">Disconnect this PC</button></div>':
 '<div><b>Connect your Windows PCs</b><p>Use a private folder that already syncs on both PCs, such as a dedicated OneDrive folder. No shared folder yet? Leave sharing off and use this PC independently.</p></div>'+
 '<div class="row"><button type="button" class="primary" data-act="createPair">Set up first PC</button><button type="button" class="clickable" data-act="joinPair">Join with a code</button></div>';
 popup('Devices','<div id="deviceCards" class="setup">'+deviceCards()+'</div><div class="setup">'+controls+'</div>',fleet.paired?'Only paired PCs with the key and folder can read updates. Each PC keeps its own project assignments.':'Sharing is off. No device reports leave this PC.');
 mode='devices';
}
function pair(join){
 folder='';
 popup(join?'Join a device group':'Set up the first PC','<label>Device name<input id="nickname" maxlength="36" required placeholder="e.g. Studio desktop"></label>'+
 '<button type="button" class="clickable alt" data-act="pickSync">'+icon('folder')+'Choose private synced folder</button><p class="sub" id="sharing">Choose the same folder on every PC.</p>'+
 (join?'<label>Pairing code<input type="password" autocomplete="off" id="pairCode" maxlength="100" required placeholder="SB3-…"></label>':'')+
 '<div class="setup"><div class="pc"><b>What paired PCs can see</b><p>Device name, task titles, agent or client, activity category, status, timestamps and anonymous IDs for active tasks. Titles may be sensitive.</p><p>No folders, progress messages, command text, briefs or results are included.</p></div></div>',
 'Updates are encrypted. Keep your pairing code separate from the shared folder. Only pair PCs you trust.',join?'Join and share':'Create code and share',join?'joinPair':'createPair');
}
function showCode(code){
 if(!code){
  popup('Pairing saved','<div class="setup"><p>Keep both apps open while your folder syncs. The other PC will appear once its first report arrives.</p></div><div id="deviceCards" class="setup">'+deviceCards()+'</div>');
  return;
 }
 popup('Pair another PC','<div class="setup"><p>On another Windows PC open Studio Board, choose Devices → Join with a code, then select the same synced folder and enter this code.</p></div><label>Private pairing code<textarea id="secret" readonly rows="3" spellcheck="false">'+esc(code)+'</textarea></label>',
 'Select the code and press Ctrl+C. Keep it private. Anyone with this code and the folder can read reports and submit updates.');
 $('secret').select();
}
function extraAction(a){
 if(a==='guide')guide();
 else if(a==='devices')devices();
 else if(a==='joinPair'||a==='createPair')pair(a==='joinPair');
 else if(a==='reveal'||a==='pickSync')rpc(a);
 else if(a==='disconnect')popup('Stop sharing on this PC?','<p class="text desc">Other PCs will continue sharing with one another. Studio Board will try to remove this PC’s last report.</p>','Old copies may remain in your sync provider’s history.','Disconnect','disconnect');
 else if(a==='newFor'){newFor=moving;addProject()}
 else return false;
 return true;
}
$('devices').innerHTML=icon('devices')+'Devices';$('guide').innerHTML=icon('guide')+'How to use';
$('modal').addEventListener('close',()=>{$('fields').replaceChildren();newFor='';moving='';mode='';folder=''});
setInterval(()=>{for(const t of document.querySelectorAll('[data-at]'))t.textContent=age(Number(t.dataset.at))},2000);
