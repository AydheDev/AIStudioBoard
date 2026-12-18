import {modelOptions} from './models.mjs';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {homedir} from 'node:os';
import {open,realpath,stat} from 'node:fs/promises';
import {join,relative,isAbsolute,sep,resolve} from 'node:path';
import {createHash} from 'node:crypto';

export const day=86400000;
export const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24);
export const clean=(s,n=120)=>typeof s==='string'?s.replace(/[\x00-\x1F\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
const sources=['appServer','cli','vscode','exec','subAgent','subAgentReview','subAgentCompact','subAgentThreadSpawn','subAgentOther','unknown'];
export const localPath=s=>typeof s==='string'?s.replace(/^\\\\\?\\(?=[a-z]:\\)/i,''):s;
function inside(base,file){
  const part=relative(localPath(base),localPath(file));
  return !isAbsolute(part)&&part!=='..'&&!part.startsWith('..'+sep);
}
export function folderProject(cwd,projects){
  if(!cwd||!isAbsolute(cwd))return '';
  return projects.filter(p=>p.path&&inside(resolve(p.path),resolve(cwd))).sort((a,b)=>b.path.length-a.path.length)[0]?.id||'';
}
export function classify(mark,turn,at,now=Date.now()){
  if(mark==='turn_aborted')return 'interrupted';
  if(mark==='task_complete')return 'completed';
  if(!mark&&turn?.completedAt)return ['completed','interrupted','failed'].includes(turn.status)?turn.status:'unknown';
  if(mark==='task_started'||turn?.status==='inProgress')return now-at<180000&&at<=now+30000?'running':'stale';
  return 'unknown';
}
const tools={apply_patch:'File edit',exec:'Tool call',exec_command:'Command',shell:'Command',shell_command:'Command',web:'Web search',spawn_agent:'Delegation',wait_agent:'Waiting for agents',write_stdin:'Command',view_image:'Image review',request_user_input_async:'Asked for input'};
export function parseEvents(raw,previous={}){
  let {mark='',action='',note='',at=0}=previous;
  for(const line of raw.split('\n')){
    const head=line.slice(0,520);
    const kind=head.match(/"type"\s*:\s*"(event_msg|response_item)"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"([^"]+)"/);
    if(!kind)continue;
    const when=Date.parse(head.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1]);
    if(!Number.isFinite(when))continue;
    const op=kind[2];
    if(kind[1]==='event_msg'&&['task_started','task_complete','turn_aborted'].includes(op)){
      mark=op;at=when;action='';if(op==='task_started')note='';continue;
    }
    if(mark==='task_complete'||mark==='turn_aborted')continue;
    if(kind[1]==='response_item'){
      if(op==='function_call'||op==='custom_tool_call'){
        const name=head.match(/"name"\s*:\s*"([\w.:-]+)"/)?.[1];
        action=Object.hasOwn(tools,name)?tools[name]:name?.startsWith('mcp')?'MCP tool':'Tool call';
      }else if(op==='web_search_call')action='Web search';
      else if(op==='message'&&line.length<256000){
        try{
          const p=JSON.parse(line).payload;
          if(p.role==='assistant'&&['commentary','final_answer',null,undefined].includes(p.phase)){
            // Preserve Markdown structure and code indentation until we make the card preview.
            const text=p.content?.filter(c=>c.type==='output_text'&&typeof c.text==='string')
              .map(c=>c.text).join('').replace(/\r\n?/g,'\n')
              .replace(/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/g,'');
            if(text?.trim()){note=text;action=p.phase==='commentary'?'Progress update':'Response'}
          }
        }catch{}
      }
      at=when;
    }else if(op==='token_count'||op==='item_completed')at=when;
  }
  return {mark,at,action,note};
}
// Tail only Codex-owned session logs. Discard partial lines. Never return raw transcript records.
async function readEvents(file,old,base){
  if(!file||!base||!file.endsWith('.jsonl')||!inside(base,file))return {};
  const path=await realpath(file);
  if(!inside(base,path))return {};
  const info=await stat(path);
  if(!info.isFile())return {};
  if(old?.file===path&&old?.mtime===info.mtimeMs&&old?.size===info.size)return old;
  const reuse=old?.file===path&&old.offset<=info.size&&info.size-old.offset<=2097152;
  let begin=reuse?old.offset:Math.max(info.size-2097152,0);
  const h=await open(path,'r');
  try{
    const buf=Buffer.alloc(info.size-begin);
    const {bytesRead}=await h.read(buf,0,buf.length,begin);
    const end=buf.subarray(0,bytesRead).lastIndexOf(10)+1;
    const start=begin&&!reuse?buf.indexOf(10)+1:0;
    const events=parseEvents(buf.toString('utf8',start,end),reuse?old:{});
    return {...events,file:path,offset:begin+end,size:info.size,mtime:info.mtimeMs};
  }finally{await h.close()}
}
// Some CLI versions return an empty turns page while another app writes.
// Read only complete records from the selected saved session, never tool data.
export async function savedTurns(base,file,id){
 if(!base||!file||!file.endsWith(id+'.jsonl')||!inside(base,file))return [];
 const path=await realpath(file);
 if(!inside(base,path)||!path.endsWith(id+'.jsonl'))return [];
 const h=await open(path,'r'),turns=[];
 try{
  const info=await h.stat();
  if(!info.isFile())return [];
  const begin=Math.max(0,info.size-8*1024*1024);
  const buffer=Buffer.alloc(info.size-begin);
  const {bytesRead}=await h.read(buffer,0,buffer.length,begin);
  const lines=buffer.toString('utf8',0,bytesRead).split('\n');
  lines.pop();
  if(begin)lines.shift();
  let turn;
  for(const line of lines){
   if(!line.includes('"event_msg"')&&!line.includes('"response_item"'))continue;
   let row;try{row=JSON.parse(line)}catch{continue}
   const p=row.payload;
   if(row.type==='event_msg'&&p?.type==='task_started'){
    turn={id:p.turn_id||row.timestamp,startedAt:Date.parse(row.timestamp)/1000,status:'inProgress',items:[]};
    turns.push(turn);
   }else if(turn&&row.type==='event_msg'&&['task_complete','turn_aborted'].includes(p?.type)){
    turn.status=p.type==='task_complete'?'completed':'interrupted';turn=null;
   }else if(turn&&row.type==='response_item'&&p?.type==='message'&&Array.isArray(p.content)){
    if(p.role==='user')turn.items.push({type:'userMessage',content:p.content.map(c=>c.type==='input_text'?{type:'text',text:c.text}:{type:c.type})});
    if(p.role==='assistant'&&['commentary','final_answer',null,undefined].includes(p.phase))
     turn.items.push({type:'agentMessage',text:p.content.filter(c=>c.type==='output_text').map(c=>c.text).join('')});
   }
  }
  return turns.slice(-24).reverse();
 }finally{await h.close()}
}
function client(t){
  if(t.parentThreadId||t.agentNickname||typeof t.source==='object'&&t.source?.subAgent)return 'Subagent';
  if(t.source==='exec')return 'Codex exec';
  if(/desktop/i.test(t.originator||''))return 'Codex Desktop';
  return ({cli:'Codex CLI',vscode:'IDE',appServer:'App server',exec:'Codex exec'})[t.source]||'Codex';
}
export function monitor(exe,onChange,onModels=()=>{}){
  const cache=new Map(),requests=new Map();
  let proc,seq=0,stopped=false,timer,base;
  function send(payload){proc.stdin.write(JSON.stringify(payload)+'\n')}
  function req(method,params){
    return new Promise((resolve,reject)=>{
      const id=++seq;
      const timeout=setTimeout(()=>{requests.delete(id);reject(Error('Monitor timed out'))},12000);
      requests.set(id,(value,failed)=>{requests.delete(id);clearTimeout(timeout);requests.delete(id);failed?reject(Error('Monitor unavailable')):resolve(value)});
      send({id,method,params});
    });
  }
  function drop(){
    const c=proc;proc=null;c?.kill();
    for(const reject of requests.values())reject(null,true);
  }
  async function connect(){
    const c=proc=spawn(exe,['app-server','--stdio'],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    const end=()=>{if(c===proc)drop()};
    c.once('error',end);c.once('close',end);c.stdin.on('error',end);
    createInterface({input:c.stdout,crlfDelay:Infinity}).on('line',line=>{
      try{const m=JSON.parse(line);if(c===proc)requests.get(m.id)?.(m.result,!!m.error)}catch{}
    });
    await req('initialize',{clientInfo:{name:'studio_monitor',version:'0.6.6'},capabilities:{experimentalApi:true}});
    send({method:'initialized',params:{}});
    base=await realpath(join(process.env.CODEX_HOME||join(homedir(),'.codex'),'sessions')).catch(()=>null);
    const models=await req('model/list',{limit:100}).catch(()=>null);
    if(models&&!stopped)onModels(modelOptions(models));
  }
  async function scan(t){
    const old=cache.get(t.id);
    let ev=await readEvents(t.path,old?.ev,base).catch(()=>({}));
    if(stopped)return;
    if(!ev.mark){
      let turn=old?.updatedAt===t.updatedAt?old.turn:null;
      if(!turn){
        const r=await req('thread/turns/list',{threadId:t.id,itemsView:'notLoaded',limit:1,sortDirection:'desc'}).catch(()=>null);
        turn=r?.data?.[0];
      }
      // An independent app-server can label a still-open desktop turn interrupted.
      // Accept it as open only with recent, independent evidence in the event stream.
      if(turn?.status==='interrupted'&&!turn.completedAt&&turn.startedAt&&ev.at>=turn.startedAt*1000)ev.mark='task_started';
      cache.set(t.id,{ev,updatedAt:t.updatedAt,turn});
    }else cache.set(t.id,{ev,updatedAt:t.updatedAt});
    const turn=cache.get(t.id).turn;
    const at=ev.at||turn?.completedAt*1000||t.updatedAt*1000;
    const status=classify(ev.mark,turn,at);
    const id=hash('thread:'+t.id);
    const name=clean(t.name)||clean(t.agentNickname)||'Codex session '+id.slice(0,6);
    return {id,title:name,client:client(t),status,at,action:ev.action,note:ev.note,cwd:t.cwd,thread:t.id,model:t.model,effort:t.reasoningEffort,role:clean(t.agentRole||t.agentNickname,52)};
  }
  async function tick(){
    let failed=false;
    try{
      if(!proc)await connect();
      const seen=new Set(),rows=[];
      let cursor,partial=false;
      do{
        if(stopped)return;
        const result=await req('thread/list',{sortKey:'updated_at',useStateDbOnly:true,limit:100,sourceKinds:sources,cursor});
        let older=false;
        for(const t of result.data){
          if(t.updatedAt*1000<Date.now()-day){older=true;continue}
          if(t.ephemeral||seen.has(t.id))continue;
          seen.add(t.id);
          const item=await scan(t);
          if(stopped)return;
          if(item&&item.at>=Date.now()-day)rows.push(item);
        }
        if(result.nextCursor&&result.nextCursor===cursor){partial=true;break}
        cursor=older?null:result.nextCursor;
        if(seen.size>=1000&&cursor){partial=true;break}
      }while(cursor);
      for(const k of cache.keys())if(!seen.has(k))cache.delete(k);
      if(!stopped)onChange(rows,partial?'Some recent sessions could not be listed.':'');
    }catch{
      failed=true;drop();
      if(!stopped)onChange(null,'Cannot read Codex sessions. Check the CLI and its app-server version. Retrying…');
    }
    if(!stopped)timer=setTimeout(tick,failed?15000:5000);
  }
  if(exe)tick();else onChange(null,'Install Codex CLI to track this PC.');
  const stop=()=>{stopped=true;clearTimeout(timer);drop()};
  stop.savedTurns=id=>savedTurns(base,cache.get(id)?.ev?.file,id);
  stop.sharedRequest=(method,params)=>{
    if(!proc||stopped||!['thread/queue/add','thread/queue/list','thread/queue/delete','thread/turns/list'].includes(method))return Promise.reject(Error('Session monitor unavailable'));
    return req(method,params);
  };
  stop.nameThread=async(threadId,name)=>{
    if(!proc||stopped)return false;
    try{await req('thread/name/set',{threadId,name:clean(name,150)});return true}catch{return false}
  };
  return stop;
}
