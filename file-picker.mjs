import {appendPaste,maxContext,maxBytes as limit} from './pastes.mjs';
const sizeLabel=n=>n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
const paperclip='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M21 11.5 12 20a6.4 6.4 0 0 1-9-9l9-9a4.3 4.3 0 0 1 6 6l-9 9a2.1 2.1 0 0 1-3-3l8-8"/></svg>';
export function overflowPaste(el,text){
 return !!text&&el.maxLength>=0&&(el.value.length-el.selectionEnd+el.selectionStart+text.replace(/\r\n?/g,'\n').length>el.maxLength);
}
async function readFile(file){
 const name=file.name,size=file.size;
 if(!size||size>limit)throw Error('Choose a nonempty file up to 20 MB.');
 if(/^image\/(png|jpeg|webp|gif)$/.test(file.type)){
  const body=await new Promise((ok,fail)=>{
   const reader=new FileReader();
   reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(Error('Could not open '+name));
   reader.readAsDataURL(file);
  });
  return {name,size,body,kind:'image'};
 }
 const bytes=await file.arrayBuffer();
 try{
  const body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if(!body||body.includes('\0'))throw Error();
  return {name,size,body,kind:'text'};
 }catch{throw Error(name+' is unsupported. Choose UTF-8 text, source code, PNG, JPEG, GIF or WebP.')}
}
export function saveAttachment(f){
 const a=document.createElement('a'),text=f.kind!=='image';
 a.download=text&&!/\.(md|txt|csv|log|json)$/i.test(f.name)?f.name+'.txt':f.name;
 a.href=text?URL.createObjectURL(new Blob([f.body],{type:'text/plain;charset=utf-8'})):f.body;
 document.body.appendChild(a);a.click();a.remove();
 if(text)setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
export function filePicker({notify,esc}){
 const drafts=new Map(),busy=new Set();
 const get=key=>drafts.get(key)||[];
 function paint(key){
  for(const el of document.querySelectorAll('textarea[data-file-key]')){
   if(el.dataset.fileKey!==key)continue;
   const area=document.getElementById(el.id+'Files');if(!area)continue;
   const list=get(key);
   const project=el.id==='brief'?document.getElementById('pid'):null;
   if(project&&!project.hasAttribute('data-original-lock'))project.dataset.originalLock=String(project.disabled);
   if(project)project.disabled=project.dataset.originalLock==='true'||list.length>0||busy.has(key);
   el.required=!list.length;
   area.querySelector('button').disabled=el.readOnly||busy.has(key);
   area.querySelector('.fileList').innerHTML=list.map((f,i)=>
    '<span class="fileChip"><button type="button" data-save-index="'+i+'" title="Save '+esc(f.name)+'"><b>'+esc(f.name)+'</b> '+sizeLabel(f.size)+'</button>'+
    '<button type="button" data-context-index="'+i+'" aria-label="'+(f.context?'Edit':'Add')+' context for '+esc(f.name)+'" title="'+esc(f.context||'Tell the agent how to use this file')+'">'+(f.context?'Edit context':'Add context')+'</button>'+
    '<button type="button" data-remove-index="'+i+'" aria-label="Remove '+esc(f.name)+'">×</button></span>').join('')+
    (busy.has(key)?'<small>Reading…</small>':'');
  }
 }
 function set(key,files){
  if(files.length>20||files.reduce((n,f)=>n+f.size,0)>limit)throw Error('Attach up to 20 files and 20 MB per message.');
  if(files.length)drafts.set(key,files);else drafts.delete(key);
  paint(key);
 }
 async function add(key,files){
  if(!files.length)return;
  if(busy.has(key))return notify('Wait for the current files to finish loading.');
  if(files.length+get(key).length>20||[...get(key),...files].reduce((n,f)=>n+f.size,0)>limit)return notify('Attach up to 20 files and 20 MB per message.');
  busy.add(key);paint(key);
  try{
   const added=await Promise.all(files.map(readFile));
   set(key,[...get(key),...added]);
  }catch(e){notify(e.message)}finally{busy.delete(key);paint(key)}
 }
 function editContext(key,file){
  const dialog=document.createElement('dialog');
  dialog.className='fileContext';
  dialog.setAttribute('aria-labelledby','contextTitle');
  dialog.innerHTML='<h2 id="contextTitle">Attachment context</h2><p class="sub"></p>'+
   '<label>How should the agent use this file?<textarea rows="5" maxlength="'+maxContext+'" placeholder="For example, use this screenshot as a colour reference only." autofocus></textarea></label>'+
   '<small></small><div class="actions"><button type="button">Cancel</button><button type="button" class="primary">Save context</button></div>';
  dialog.querySelector('p').textContent=file.name;
  const field=dialog.querySelector('textarea'),[cancel,save]=dialog.querySelectorAll('button');
  field.value=file.context||'';
  field.oninput=()=>dialog.querySelector('small').textContent=field.value.length+' / '+maxContext;
  field.oninput();
  cancel.onclick=()=>dialog.close();
  save.onclick=()=>{
   const list=get(key);
   dialog.close();
   if(!list.includes(file))return notify('Attachment changed. Reopen the file to add context.');
   set(key,list.map(f=>f===file?{...f,context:field.value.trim()}:f));
  };
  dialog.onclose=()=>dialog.remove();
  document.body.appendChild(dialog);dialog.showModal();
 }
 function mount(el,key){
  if(!el)return;
  const old=el.dataset.fileKey;
  el.dataset.fileKey=key;
  if(old!==undefined){if(old!==key)paint(key);return}
  const area=document.createElement('div');area.className='fileStrip';area.id=el.id+'Files';
  area.innerHTML='<button type="button" class="attachFiles" title="Attach files or drop them here" aria-label="Attach files">'+paperclip+'</button>'+
   '<input type="file" multiple hidden><div class="fileList" aria-live="polite"></div>';
  const picker=area.querySelector('input');
  const label=el.closest('label');
  if(label)label.after(area);else el.before(area);
  area.onclick=e=>{
   const b=e.target.closest('button');if(!b)return;
   const k=el.dataset.fileKey;
   if(b.hasAttribute('data-save-index'))return saveAttachment(get(k)[+b.dataset.saveIndex]);
   if(el.readOnly)return;
   if(b.hasAttribute('data-context-index'))return editContext(k,get(k)[+b.dataset.contextIndex]);
   if(b.hasAttribute('data-remove-index'))set(k,get(k).filter((_,i)=>i!==Number(b.dataset.removeIndex)));
   else {picker.dataset.dest=k;picker.click()}
  };
  picker.onchange=()=>{
   const dest=picker.dataset.dest??el.dataset.fileKey;
   delete picker.dataset.dest;
   if(!el.readOnly&&dest===el.dataset.fileKey)add(dest,[...picker.files]);
   else notify('Chat changed. Select the files in the intended chat.');
   picker.value='';
  };
  el.addEventListener('paste',e=>{
   if(el.readOnly||!e.clipboardData)return;
   const k=el.dataset.fileKey,files=[...e.clipboardData.files],body=e.clipboardData.getData('text/plain');
   if(files.length&&!overflowPaste(el,body)){e.preventDefault();add(k,files);return}
   if(!overflowPaste(el,body))return;
   e.preventDefault();
   try{set(k,appendPaste(get(k),body))}
   catch(err){notify(err.message)}
  });
  const host=el.closest('#compose,.replyInput')||label||area;
  host.addEventListener('dragover',e=>{
   if(!e.dataTransfer.types.includes('Files'))return;
   e.preventDefault();host.classList.add('fileDrop');
  });
  host.addEventListener('dragleave',()=>host.classList.remove('fileDrop'));
  host.addEventListener('drop',e=>{
   host.classList.remove('fileDrop');
   if(!e.dataTransfer.files.length)return;
   e.preventDefault();if(!el.readOnly)add(el.dataset.fileKey,[...e.dataTransfer.files]);
  });
  paint(key);
 }
 function fields(id){
  const el=document.getElementById(id),key=el.dataset.fileKey,files=get(key);
  if(busy.has(key)){notify('Wait for files to finish loading.');return null}
  const body=el.value.trim()?el.value:files.length?'Use the attached '+(files.length===1?'file':'files')+' as my message.':'';
  return {body,files};
 }
 function history(j){
  return (j.attachments||[]).map(f=>'<button type="button" class="savedFile" data-file="'+esc(f.id)+'" data-owner="'+esc(j.id)+'" title="Save attachment">'+paperclip+esc(f.name)+' · '+sizeLabel(f.size)+'</button>'+
   (f.context?'<span class="savedContext">'+esc(f.context)+'</span>':'')).join('');
 }
 return {mount,get,set,fields,history,clear:key=>set(key,[])};
}
