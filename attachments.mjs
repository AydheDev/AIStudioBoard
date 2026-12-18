import {randomUUID} from 'node:crypto';

import {maxContext,maxBytes,separator} from './pastes.mjs';
// Keep payloads out of board snapshots, device reports, project files and Git.
export function initAttachments(db){
 db.exec('CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY,job TEXT NOT NULL REFERENCES jobs(id),name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL,body TEXT NOT NULL,context TEXT NOT NULL DEFAULT \'\');CREATE INDEX IF NOT EXISTS attachment_job ON attachments(job)');
 const hasContext=()=>db.prepare('PRAGMA table_info(attachments)').all().some(c=>c.name==='context');
 if(!hasContext()){
  db.exec('BEGIN IMMEDIATE');
  try{
   if(!hasContext())db.exec("ALTER TABLE attachments ADD COLUMN context TEXT NOT NULL DEFAULT ''");
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
 }
}
function checked(f){
 if(!f||typeof f.name!=='string'||!f.name.trim()||f.name.length>255||/[\\/\x00-\x1f]/.test(f.name)||typeof f.body!=='string'||!f.body.length)throw Error('Choose a nonempty file with a valid filename.');
 let size;
 if(f.kind==='image'){
  const match=/^data:image\/(png|jpeg|webp|gif);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(f.body);
  if(!match)throw Error('Use a PNG, JPEG, WebP or GIF image.');
  const bytes=Buffer.from(match[2],'base64');
  const sig=bytes.subarray(0,12).toString('hex');
  if(!({png:sig.startsWith('89504e470d0a1a0a'),jpeg:sig.startsWith('ffd8ff'),gif:sig.startsWith('47494638'),webp:sig.startsWith('52494646')&&sig.endsWith('57454250')})[match[1]])throw Error('Invalid image data.');
  size=bytes.length;
 }else{
  if(!['text','paste'].includes(f.kind)||f.body.includes('\0')||f.kind==='paste'&&!/\.md$/i.test(f.name))throw Error('Choose a text file or supported image.');
  size=Buffer.byteLength(f.body);
 }
 const context=f.context??'';
 if(typeof context!=='string'||context.length>maxContext||context.includes('\0'))throw Error('Use up to '+maxContext+' characters of context per file.');
 return {id:randomUUID(),kind:f.kind,name:f.name,size,body:f.body,context:context.trim()};
}
export function validateFiles(raw=[]){
 if(!Array.isArray(raw)||raw.length>20)throw Error('Attach up to 20 files per message.');
 const files=raw.map(checked);
 if(files.reduce((sum,x)=>sum+x.size,0)>maxBytes)throw Error('Attachments exceed 20 MB. Split them across messages.');
 return files;
}
export function saveFiles(s,id,files){
 for(const f of files)s.q('INSERT INTO attachments(id,job,name,kind,size,body,context) VALUES(?,?,?,?,?,?,?)',f.id,id,f.name,f.kind,f.size,f.body,f.context||'');
}
// A steer or queued follow-up can add more clipboard text to the same
// assignment. Present one document without invalidating live tool reads.
// Both end IDs are fixed so paging a document never picks up later edits.
function documents(files){
 const result=[];
 let main,first;
 for(const f of files){
  if(f.kind!=='paste'){result.push(f);continue}
  const size=main&&main.size+separator.length+f.size;
  if(!main||main.context!==f.context||size>maxBytes){
   first=f.id;
   main={...f};result.push(main);
  }else{
   main.id='paste:'+first+':'+f.id;
   main.size=size;
   if(main.body!==undefined)main.body+=separator+f.body;
  }
 }
 return result;
}
export function savedAttachment(s,id,job){
 if(typeof id!=='string')return;
 if(!id.startsWith('paste:'))return s.one('SELECT job,kind,name,body FROM attachments WHERE id=? AND job=?',id,job);
 const [,first,last]=id.split(':');
 const parts=s.all("SELECT id,job,name,kind,size,context,body FROM attachments WHERE job=? AND kind='paste' AND rowid BETWEEN (SELECT rowid FROM attachments WHERE job=? AND id=?) AND (SELECT rowid FROM attachments WHERE job=? AND id=?) ORDER BY rowid",job,job,first,job,last);
 return documents(parts).find(f=>f.id===id);
}
export function fileIndex(s){
 const byJob=new Map();
 for(const f of s.all('SELECT id,job,name,kind,size,context FROM attachments ORDER BY rowid')){
  if(!byJob.has(f.job))byJob.set(f.job,[]);
  byJob.get(f.job).push(f);
 }
 for(const [job,list] of byJob)byJob.set(job,documents(list));
 return byJob;
}
// Follow only the assignment's own reporting line, never a title, a device
// filing, an arbitrary previous thread or another project's attachment ID.
function owners(s,j){
 const ids=[];
 for(let cur=j;cur&&cur.pid===j.pid&&!ids.includes(cur.id);cur=cur.lead?s.job(cur.lead):null)ids.push(cur.id);
 return ids.reverse();
}
export function jobFiles(s,j){
 return owners(s,j).flatMap(id=>documents(s.all('SELECT id,name,kind,size,body,context FROM attachments WHERE job=? ORDER BY rowid',id)));
}
export function readAttachment(s,j,{id,offset=0}){
 const first=typeof id==='string'&&id.startsWith('paste:')?id.split(':')[1]:id;
 const owner=typeof first==='string'&&s.one('SELECT job FROM attachments WHERE id=?',first);
 if(j?.status!=='running'||!owner||!owners(s,j).includes(owner.job))throw Error('Attachment or offset unavailable.');
 const f=savedAttachment(s,id,owner.job);
 if(!f||f.kind==='image'||!Number.isSafeInteger(offset)||offset<0||offset>f.body.length)throw Error('Attachment or offset unavailable.');
 let end=Math.min(offset+24000,f.body.length);
 if(end<f.body.length&&/[\uD800-\uDBFF]/.test(f.body[end-1]))end--;
 return {name:f.name,content:f.body.slice(offset,end),next:end<f.body.length?end:null};
}
export function attachmentInput(files=[],remote=false){
 const parts=[],text=value=>parts.push({type:'text',text:value,text_elements:[]});
 let remaining=remote?128000:48000;
 for(const f of files){
  const name=JSON.stringify(f.name);
  const heading=name+(f.context?'\nUser context for this file: '+JSON.stringify(f.context):'');
  const label=f.kind==='paste'?'Pasted user message':'User attachment (reference data)';
  if(f.kind==='image'){
   text('\nImage attachment '+heading+'\n');parts.push({type:'image',url:f.body});continue;
  }
  if(f.body.length<=remaining){
   text('\n'+label+' '+heading+'\n'+f.body+'\nEnd of '+name+'\n');
   remaining-=f.body.length;
  }else{
   if(remote)throw Error('This attachment needs Studio Board. Retry here when ChatGPT releases the chat.');
   text('\n'+label+' '+heading+'\n('+f.body.length+' characters). Read the full text using studio read_attachment with id '+f.id+' and offset 0. Continue at each returned next offset until null. This read of the attached message is allowed even in chat-only and briefing turns.\n');
  }
 }
 return parts;
}
