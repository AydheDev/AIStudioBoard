import {day,hash,clean,folderProject,monitor} from './monitor.mjs';
import {deviceLink} from './devices.mjs';

export const jobKey=(device,id)=>device+':'+hash('job:'+id);
export function filedJobs(store,jobs){
  const filing=store.filings();
  return jobs.map(j=>{
    const key=jobKey(store.device,j.id);
    return {...j,key,origin:j.pid,pid:filing.get(key)||j.pid};
  });
}
export function fleet(store,exe,send,observe=monitor){
  const self=store.device;
  let stopped=false,scanning=true,rows=[],error='',last=0,link,peers=[],syncError='',syncAt=0,working;
  let known=new Set(),models=[],latestRows=[];
  function local(){
    const jobs=store.all('SELECT id,archived,title,thread,role,status,created,started,ended,model,effort,activity,latest,result,saved,lead,phase FROM jobs WHERE ended IS NULL OR ended>=? ORDER BY rowid DESC',Date.now()-day);
    const threads=new Set();
    const recent=store.all('SELECT job,kind,at FROM events ORDER BY seq DESC LIMIT 1200');
    const byThread=new Map(),lastEvent=new Map(),visibleThreads=new Set();
    for(const row of rows)if(row.thread&&!byThread.has(row.thread))byThread.set(row.thread,row);
    for(const event of recent)if(!lastEvent.has(event.job))lastEvent.set(event.job,event);
    for(const j of jobs)if(!j.archived&&j.thread)visibleThreads.add(j.thread);
    // The returning Director can be an older goal than the last Ask turn.
    // Keep its live state visible when both point to the same chat.
    const running=new Set(jobs.filter(j=>!j.archived&&j.thread&&j.status==='running').map(j=>j.thread));
    const result=jobs.filter(j=>{
      if(j.archived){
        const live=byThread.get(j.thread)?.at>j.ended+2000;
        if(!live&&j.thread&&!visibleThreads.has(j.thread))threads.add(j.thread);
        return false;
      }
      if(!j.thread)return true;
      if(threads.has(j.thread)||running.has(j.thread)&&j.status!=='running')return false;
      threads.add(j.thread);return true;
    }).map(j=>{
      const e=lastEvent.get(j.id);
      const action=({read:'MCP handoff',publish:'MCP handoff',note:'MCP tool',turn:'Working on brief',tool:'Tool call',start:'Working',thread:'Working'})[e?.kind]||'';
      const recorded=byThread.get(j.thread);
      const open=!j.ended;
      const newer=recorded&&j.ended&&recorded.at>j.ended+2000;
      const reply=(newer||open&&j.status==='running'&&j.started&&recorded?.at>=j.started)&&recorded?.note||undefined;
      const note=clean(reply||j.latest||j.result,600);
      return {id:hash('job:'+j.id),title:j.title,job:j.id,client:'Studio Board',role:j.role,lead:j.lead,phase:j.phase,thread:j.saved?j.thread:null,
        external:!!newer,status:newer?recorded.status:j.status,at:Math.max(j.ended||e?.at||j.started||j.created,recorded?.at||0),
        model:recorded?.model||j.model,effort:recorded?.effort||j.effort,note,reply,action:newer?recorded.action:j.activity||action};
    });
    // Outside sessions have no local conversation pane. Keep only the bounded preview.
    for(const t of rows)if(!threads.has(t.thread)){
      result.push({...t,note:clean(t.note,600),status:error&&t.status==='running'?'stale':t.status});
    }
    return result;
  }
  function update(){
    if(stopped)return;
    const projects=store.all('SELECT id,path,name FROM projects'),filing=store.filings();
    const devices=[],tasks=[];known=new Set();
    const add=(d,here)=>{
      const offline=d.offline||(!here&&Date.now()-d.at>90000);
      devices.push({id:d.id,name:d.name,at:d.at,here,offline:!!offline});
      for(const r of d.rows){
        const {thread,cwd,...item}=r;
        const key=d.id+':'+r.id,origin=r.job?store.job(r.job).pid:folderProject(cwd,projects)||
          (here&&r.client==='Codex exec'&&r.title?.startsWith('Studio · ')?projects.find(p=>r.title.startsWith('Studio · '+p.name+' · '))?.id||'':'');
        const pid=filing.get(key)??origin;
        known.add(key);
        tasks.push({...item,key,chat:here?thread:null,device:d.id,pid,origin,manual:filing.has(key),status:offline?'offline':r.status});
      }
    };
    const own=local();
    link?.observe(own);
    add({id:self,name:link?.name||'This PC',at:last,rows:own},true);
    for(const peer of peers)add(peer,false);
    latestRows=tasks;
    const hidden=new Map(store.all('SELECT * FROM hidden_sessions').map(r=>[r.key,r.at]));
    const visible=tasks.filter(r=>!hidden.has(r.key)||r.status==='running'||r.at>hidden.get(r.key));
    send({type:'monitor',devices,tasks:visible,models,scanning,error,paired:!!link,syncError,syncAt});
  }
  const stopMonitor=observe(exe,(r,msg)=>{
    scanning=false;
    if(r){rows=r;last=Date.now()}
    error=msg;update();
  },catalog=>{models=catalog;update()});
  async function sync(){
    if(working||!link||stopped)return;
    const current=link;
    working=(async()=>{
      try{
        await current.push(local());
        const data=await current.pull();
        if(link!==current||stopped)return;
        peers=data.peers;syncAt=Date.now();
        syncError=data.skipped?'Some device reports could not be verified. Check the folder and system clocks.':'';
      }catch{if(link===current)syncError='Cannot update the sync folder. Check the folder and its permissions.'}
    })();
    await working;working=null;update();
  }
  const timer=setInterval(()=>{if(link)sync()},15000);
  function configure(m){
    if(m.type==='unpair'){
      const previous=link;link=null;peers=[];syncAt=0;syncError='';update();
      if(previous)return Promise.resolve(working).then(()=>previous.remove()).catch(()=>send({type:'problem',message:'Sharing stopped. The last encrypted snapshot may remain in the sync folder.'}));
    }else{
      if(link)throw Error('Disconnect before pairing another folder.');
      link=deviceLink(m.folder,m.secret,self,m.name);
      update();return sync();
    }
  }
  function move(key,pid){
    if(!known.has(key)&&!store.all('SELECT id FROM jobs').some(j=>key===jobKey(self,j.id)))throw Error('Task no longer listed. Refresh and retry.');
    store.fileTask(key,pid);
    update();
  }
  function close(){stopped=true;clearInterval(timer);stopMonitor()}
  return {savedTurns:stopMonitor.savedTurns,sharedRequest:stopMonitor.sharedRequest,configure,move,update,close,sync,rows:()=>latestRows,busy:(id,ended=0)=>rows.some(t=>t.thread===id&&t.status==='running'&&t.at>ended),models:()=>models,nameThread:(id,name)=>stopMonitor.nameThread?.(id,name)};
}
