import {join,dirname,relative,isAbsolute,sep} from 'node:path';
import {existsSync,lstatSync,readFileSync,writeFileSync,readdirSync,mkdirSync,realpathSync,renameSync,unlinkSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {writable,info,expectedPath,parseScope,allowed,validateBinding} from './integration.mjs';
import {settings} from './policy.mjs';
import {z} from 'zod';

const file=z.string().min(1).max(300);
export const fileTools={
 list_files:['List immediate entries of the sparse worktree. Supply a relative folder or omit path for root.',{path:file.optional()},true],
 read_file:['Read a UTF-8 project file. Offsets count characters. Use the returned text to make a unique replacement.',{path:file,offset:z.number().int().nonnegative().optional()},true],
 edit_file:['Actually change a worktree file. Supply relative path, exact unique before text and replacement after text. To create a new file pass before as an empty string and after as the complete contents.',{path:file,before:z.string().max(64000),after:z.string().max(128000)},false]
};
const fail=msg=>{throw Error(msg)};
const valid=part=>/^[\p{L}\p{N}_@+() -][\p{L}\p{N}_@+() .-]*$/u.test(part)&&!/[. ]$/.test(part)&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part);
const scopePath=(base,raw,create)=>{
 const parts=raw?raw.replaceAll('\\','/').split('/'):[];
 if(parts.some(part=>!valid(part)))fail('Use a relative project path without hidden or special names.');
 let path=base;
 for(const [idx,part] of parts.entries()){
  path=join(path,part);
  if(!existsSync(path)&&create&&idx<parts.length-1)mkdirSync(path);
  if(existsSync(path)){
   const stat=lstatSync(path),rel=relative(base,realpathSync(path));
   if(stat.isSymbolicLink()||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep)||stat.isFile()&&stat.nlink>1)fail('Links cannot be edited.');
  }
 }
 return path;
};
export function editInTree(s,id,tool,args){
 const j=s.job(id);
 if(!j||j.status!=='running'||(!writable(j)&&tool==='edit_file'))fail('No active implementation assignment.');
 const c=info(j),p=s.project(j.pid),policy=JSON.parse(j.policy);
 if(policy.access==='chat')fail('No file access for chat only.');
 if(!p?.path)fail('No active implementation assignment.');
 if(writable(j)){
  validateBinding(settings(s).read(j.pid),policy);
  if(c?.stage!=='editing'||c.path!==expectedPath(p.path,j.id)||lstatSync(c.path).isSymbolicLink()||lstatSync(dirname(c.path)).isSymbolicLink())fail('Invalid checkout.');
 }
 const base=realpathSync(writable(j)?c.path:p.path),name=(args.path||'').replaceAll('\\','/');
 if(tool==='list_files'){
  const dir=scopePath(base,name);
  return {scope:policy.access==='full'?'Full project access via local commands':c?.scope||'read only',entries:readdirSync(dir,{withFileTypes:true}).filter(e=>valid(e.name)&&!e.isSymbolicLink()&&!/^(node_modules|bin|obj|vendor|secrets?|credentials)$/i.test(e.name)).slice(0,350).map(e=>e.name+(e.isDirectory()?'/':''))};
 }
 if(!name||!allowed(name,['@root',name.split('/')[0]]))fail('This file is protected.');
 const edit=tool==='edit_file';
 if(edit&&!allowed(name,parseScope(policy.sparse)))fail('File outside authorised scope.');
 const path=scopePath(base,name,edit&&!args.before);
 const exists=existsSync(path);
 let body='',bom=false;
 if(exists){
  const st=lstatSync(path);
  if(!st.isFile()||st.size>2097152)fail('Expected a text file of at most 2 MB.');
  const bytes=readFileSync(path);
  bom=bytes.subarray(0,3).toString('hex')==='efbbbf';
  if(bytes.includes(0))fail('Binary file.');
  body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 }
 if(tool==='read_file'){
  if(!exists)fail('File not found.');
  const start=args.offset||0;
  return {path:name,length:body.length,offset:start,text:body.slice(start,start+24000)};
 }
 if(!edit||typeof args.before!=='string'||typeof args.after!=='string'||args.after.includes('\0'))fail('Invalid edit.');
 if(!exists&&args.before)fail('No matching file.');
 if(exists&&!args.before&&body)fail('File exists. Specify unique before text.');
 const eol=body.includes('\r\n')?'\r\n':'\n';
 const norm=text=>text.replace(/\r?\n/g,eol);
 const before=norm(args.before),after=norm(args.after),index=body.indexOf(before);
 if(index<0||index!==body.lastIndexOf(before))fail('The original text must match exactly once. Read the current file first.');
 const result=body.slice(0,index)+after+body.slice(index+before.length);
 if(result===body||Buffer.byteLength(result)>2097152)fail('No change or file too large.');
 const bytes=(bom?'\uFEFF':'')+result;
 if(!exists)writeFileSync(path,bytes,{flag:'wx'});
 else{
  const tmp=path+'.'+randomUUID()+'.tmp';
  writeFileSync(tmp,bytes,{flag:'wx'});
  try{renameSync(tmp,path)}finally{if(existsSync(tmp))unlinkSync(tmp)}
 }
 s.event(id,'edit',(exists?'Edited ':'Created ')+name);
 return {saved:true,path:name,length:result.length};
}
