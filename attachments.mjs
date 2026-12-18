import {randomUUID} from 'node:crypto';

// Keep payloads out of board snapshots, device reports, project files and Git.
export function initAttachments(db){
 db.exec('CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY,job TEXT NOT NULL REFERENCES jobs(id),name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL,body TEXT NOT NULL);CREATE INDEX IF NOT EXISTS attachment_job ON attachments(job)');
}
const MB=1024*1024;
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
 return {id:randomUUID(),kind:f.kind,name:f.name,size,body:f.body};
}
export function validateFiles(raw=[]){
 if(!Array.isArray(raw)||raw.length>20)throw Error('Attach up to 20 files per message.');
 const files=raw.map(checked);
 if(files.reduce((sum,x)=>sum+x.size,0)>20*MB)throw Error('Attachments exceed 20 MB. Split them across messages.');
 return files;
}
export function saveFiles(s,id,files){
 for(const f of files)s.q('INSERT INTO attachments(id,job,name,kind,size,body) VALUES(?,?,?,?,?,?)',f.id,id,f.name,f.kind,f.size,f.body);
}
export function fileIndex(s){
 const byJob=new Map();
 for(const f of s.all('SELECT id,job,name,kind,size FROM attachments ORDER BY rowid')){
  if(!byJob.has(f.job))byJob.set(f.job,[]);
  byJob.get(f.job).push(f);
 }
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
 return owners(s,j).flatMap(id=>s.all('SELECT id,name,kind,size,body FROM attachments WHERE job=? ORDER BY rowid',id));
}
export function readAttachment(s,j,{id,offset=0}){
 const f=s.one('SELECT job,kind,name,body FROM attachments WHERE id=?',id);
 if(j?.status!=='running'||!f||!owners(s,j).includes(f.job)||f.kind==='image'||!Number.isSafeInteger(offset)||offset<0||offset>f.body.length)throw Error('Attachment or offset unavailable.');
 let end=Math.min(offset+24000,f.body.length);
 if(end<f.body.length&&/[\uD800-\uDBFF]/.test(f.body[end-1]))end--;
 return {name:f.name,content:f.body.slice(offset,end),next:end<f.body.length?end:null};
}
export function attachmentInput(files=[],remote=false){
 const parts=[],text=value=>parts.push({type:'text',text:value,text_elements:[]});
 let remaining=remote?128000:48000;
 for(const f of files){
  const name=JSON.stringify(f.name);
  const label=f.kind==='paste'?'Pasted user message':'User attachment (reference data)';
  if(f.kind==='image'){
   text('\nImage attachment '+name+'\n');parts.push({type:'image',url:f.body});continue;
  }
  if(f.body.length<=remaining){
   text('\n'+label+' '+name+'\n'+f.body+'\nEnd of '+name+'\n');
   remaining-=f.body.length;
  }else{
   if(remote)throw Error('This attachment needs Studio Board. Retry here when ChatGPT releases the chat.');
   text('\n'+label+' '+name+' ('+f.body.length+' characters). Read the full text using studio read_attachment with id '+f.id+' and offset 0. Continue at each returned next offset until null. This read of the attached message is allowed even in chat-only and briefing turns.\n');
  }
 }
 return parts;
}
