import test from 'node:test';
import assert from 'node:assert/strict';
import {layout,levels,networkJobs,explainWaits} from './network.mjs';

const jobs=n=>Array.from({length:n},(_,id)=>({id:'j'+id}));
function check(graph,items,width){
 const {nodes,extent}=graph;
 assert.deepEqual(nodes.map(n=>n.id).sort(),items.map(j=>j.id).sort());
 for(const [i,a] of nodes.entries()){
  assert.ok(a.x>=0&&a.x+a.w<=width&&a.y>=0&&a.y+a.h<=extent);
  for(const b of nodes.slice(0,i)){
   assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
  }
 }
}

test('a 23-assignment project fits in ordered rows at desktop and compact sizes',()=>{
 const items=jobs(23);
 for(const [w,h] of [[691,350],[754,450],[1230,500],[1570,640]]){
  const g=layout(items,[],w,h);
  check(g,items,w);
  assert.ok(g.extent<=h);
  assert.ok(g.nodes[0].y<g.nodes.at(-1).y);
 }
 assert.ok(layout(items,[],1570,640).index>layout(items,[],691,350).index);
});

test('all sizes keep every card inside the canvas without overlaps or horizontal panning',()=>{
 for(const n of [0,1,2,5,6,10,23,100,143]){
  const items=jobs(n);
  for(const [w,h] of [[280,200],[528,260],[940,555],[1950,1100]]){
   for(const offset of [-4,0,2,5]){
    const g=layout(items,[],w,h,offset);
    check(g,items,w);
    if(!offset&&g.index>0)assert.ok(g.extent<=h);
   }
  }
 }
});

test('overflow grows vertically at the minimum readable size and Fit restores the layout',()=>{
 const items=jobs(143),g=layout(items,[],690,360);
 assert.equal(g.index,0);
 assert.ok(g.extent>360);
 assert.ok(g.nodes.every(n=>n.w>=levels[0][0]&&n.h>=levels[0][1]));
 assert.ok(layout(items,[],690,360,1).extent>g.extent);
 assert.deepEqual(layout(items,[],690,360,0),g);
});

test('missing leads, cycles and shared dependencies preserve each card and valid edge once',()=>{
 const items=[{id:'a',lead:'b'},{id:'b',lead:'a'},{id:'c',lead:'hidden'},{id:'d',source:'c'}];
 const deps=[{parent:'a',child:'b'},{parent:'d',child:'d'},{parent:'c',child:'b'},{parent:'c',child:'b'},{parent:'hidden',child:'b'}];
 const graph=layout(items,deps,640,440);
 check(graph,items,640);
 assert.deepEqual(graph.links.map(l=>[l.from,l.to,l.kind]),[
  ['b','a','lead'],['a','b','lead'],['c','d','handoff'],['c','b','dependency']
 ]);
});

test('legacy Ask attempts and delegation share one Director above the manager',()=>{
 const turns=jobs(5).map((j,i)=>({...j,created:i,title:'Question '+i,phase:'ask',saved:1,pid:'p',thread:'setup',status:i===2||i===3?'review':'completed'}));
 const goal={id:'goal',phase:'wrap',thread:'delegation',pid:'p'},manager={id:'manager',phase:'director',lead:'goal',pid:'p'};
 const input=[...turns,goal,manager];
 const graph=networkJobs(input,[{parent:'j1',child:'goal'},{parent:'j2',child:'j3'}]);
 assert.equal(graph.jobs.length,2);
 assert.equal(graph.jobs.find(j=>j.id==='j4').assignments,6);
 assert.equal(graph.jobs.find(j=>j.id==='manager').lead,'j4');
 assert.deepEqual(graph.links,[]);
 assert.equal(input.length,7);
 assert.equal(networkJobs([...input.reverse(),{...turns[0],id:'other',thread:'fresh'}],[]).jobs.length,2);
});

test('distinguish prerequisites, user approval, tests and remote replies',()=>{
 const jobs=[{id:'lead',role:'Technical lead',status:'running',lead:'pm'},
  {id:'pm',status:'waiting',phase:'collect'},{id:'art',status:'waiting',lead:'pm'},
  {id:'test',status:'waiting'},{id:'chat',status:'waiting',bridge:'responding'}];
 const get=()=>explainWaits(jobs,[{parent:'lead',child:'art'}],[{task:'test',status:'approval'}]);
 const [lead,pm,art,test,chat]=get();
 assert.equal(lead.wait,undefined);
 assert.equal(pm.wait.who,'agents');
 assert.match(art.wait.detail,/Technical lead/);
 assert.equal(test.wait.who,'you');
 assert.equal(chat.wait.who,'ChatGPT');
 jobs[0].status='approval';
 assert.equal(get()[2].wait.who,'you');
});

test('delegation hierarchy stays stable across updates and wrap widths',()=>{
 const items=[{id:'chat',phase:'ask'},{id:'root'},{id:'manager',lead:'root'},...jobs(4).map(j=>({...j,lead:'manager'}))];
 for(const w of [300,600,1200]){
  const g=layout(items,[],w,650);
  check(g,items,w);
  const y=id=>g.nodes.find(n=>n.id===id).y;
  assert.ok(y('root')<y('manager')&&y('manager')<y('j0')&&y('j3')<y('chat'));
  assert.deepEqual(g.nodes,layout(items.slice().reverse(),[],w,650).nodes);
 }
});

test('repeated goals grow one project hierarchy and retain active work and distinct specialists',()=>{
 const turns=[
  ['a','ask'],['d1','wrap'],['m1','collect','d1'],['w1','worker','m1','QA'],['w2','worker','m1','Art'],
  ['d2','wrap'],['m2','director','d2'],['w3','worker','m2','qa'],['w4','worker','m2','Audio'],['b','ask']
 ].map(([id,phase,lead,role],created)=>({pid:'p',id,phase,lead,role,created,status:id==='d2'?'waiting':id==='m2'?'running':'completed'}));
 const others=[{...turns[0],pid:'x',id:'other'},{...turns[3],phase:'custom',id:'independent'}];
 const g=networkJobs([...turns,...others],[{parent:'w2',child:'w1'},{parent:'w3',child:'w4'}]);
 const nodes=new Map(g.jobs.map(j=>[j.id,j]));
 assert.equal(nodes.size,7);
 assert.equal(nodes.get('m2').lead,'d2');
 for(const id of ['w2','w3','w4'])assert.equal(nodes.get(id).lead,'m2');
 assert.deepEqual(g.links,[{parent:'w3',child:'w4'}]);
 assert.equal(nodes.get('w3').created,3);
 assert.equal(turns[4].lead,'m1');
});
