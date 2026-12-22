// An autonomous timeout is an inactivity window. Poll the owner of the actual
// turn twice before deciding it is unresponsive. A long build can remain quiet.
export function watchdog(session,windowMs,report,stop,now=Date.now){
 let misses=0,lastCheck=now(),busy=false,closed=false;
 async function check(){
  const sample=session.progress;
  if(closed||busy||now()-lastCheck<windowMs)return;
  if(now()-sample<windowMs){
   misses=0;
   lastCheck=now();
   report('Progress confirmed by Codex activity');
   return;
  }
  busy=true;
  let state;
  try{state=await session.health()}catch{state='unreachable'}
  busy=false;
  if(closed)return;
  lastCheck=now();
  if(session.progress!==sample||state==='tool'||state==='thinking'){
   misses=0;
   report(session.progress!==sample?'Progress confirmed by Codex activity':state==='tool'?'Long operation still running':'Codex confirmed the active turn');
   return;
  }
  report('Checking quiet session · '+state);
  if(++misses>=2){closed=true;stop()}
 }
 return {check,close(){closed=true}};
}
