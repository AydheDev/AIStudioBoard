import test from 'node:test';
import assert from 'node:assert/strict';
import {layout,levels} from './network.mjs';

const jobs=n=>Array.from({length:n},(_,id)=>({id:'j'+id}));
function check(graph,items,width){
 const {nodes,extent}=graph;
 assert.deepEqual(nodes.map(n=>n.id).sort(),items.map(j=>j.id).sort());
 for(const [i,a] of nodes.entries()){
  assert.ok(a.x>=0&&a.x+a.w<=width&&a.y>=0&&a.y+a.h<=extent);
  assert.ok(a.side<0?a.y+a.h<graph.mid-18:a.y>graph.mid+18);
  for(const b of nodes.slice(0,i)){
   assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
  }
 }
}

test('a 23-assignment project fits around the bridge at desktop and compact sizes',()=>{
 const items=jobs(23);
 for(const [w,h] of [[691,350],[754,450],[1230,500],[1570,640]]){
  const g=layout(items,[],w,h);
  check(g,items,w);
  assert.ok(g.extent<=h);
  assert.ok(g.nodes.some(n=>n.side>0)&&g.nodes.some(n=>n.side<0));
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
  ['b','a','lead'],['a','b','lead'],['c','d','handoff'],['c','b','dependency'],
  [null,'c','bridge'],[null,'a','bridge']
 ]);
});
