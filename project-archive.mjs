// A per-device visibility preference. Never change the job, team or Git records.
const key=id=>'project-archive:'+id;
export function isArchived(store,pid){
 return !!store.one('SELECT 1 FROM settings WHERE name=?',key(pid));
}
export function setProjectArchive(store,pid,hide){
 if(typeof pid!=='string'||typeof hide!=='boolean'||!store.project(pid))throw Error('Choose a project to archive or restore.');
 if(hide)store.q('INSERT OR IGNORE INTO settings(name,value) VALUES(?,?)',key(pid),String(Date.now()));
 else store.q('DELETE FROM settings WHERE name=?',key(pid));
}
export function archivedProjects(store){
 return store.all("SELECT p.id,p.name,p.path FROM projects p JOIN settings s ON s.name='project-archive:'||p.id ORDER BY s.value DESC,p.name");
}

// Filter the local view only. The native host still sees running work on exit.
// A filed task can have a different project of origin from its display project.
export function projectView(board){
 const hidden=new Set((board.archivedProjects||[]).map(p=>p.id));
 if(!hidden.size)return board;
 const visible=row=>!hidden.has(row.pid)&&!hidden.has(row.origin);
 const jobs=board.jobs.filter(visible);
 const ids=new Set(jobs.map(j=>j.id));
 const events=board.events.filter(e=>ids.has(e.job)&&(!e.target||ids.has(e.target)));
 return {...board,projects:board.projects.filter(p=>!hidden.has(p.id)),jobs,events,
  roles:[...new Set(jobs.map(j=>j.role))],memory:board.memory.filter(visible),
  hidden:board.hidden.filter(visible),guesthouse:(board.guesthouse||[]).filter(visible),
  deps:board.deps.filter(d=>ids.has(d.child)&&ids.has(d.parent)),
  checks:board.checks.filter(c=>visible(c)&&(!c.task||ids.has(c.task)))};
}
export function projectFleet(snapshot,archive=[]){
 const hidden=new Set(archive.map(p=>p.id));
 return hidden.size?{...snapshot,tasks:snapshot.tasks.filter(t=>!hidden.has(t.pid)&&!hidden.has(t.origin))}:snapshot;
}
