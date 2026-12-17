import {writeFileSync} from 'node:fs';
const shape=['   X      X   ','    X    X    ','   XXXXXXXX   ','  XXXXXXXXXX  ',' XXX  XX  XXX ','XXXX  XX  XXXX','XXXXXXXXXXXXXX','X XXXXXXXXXX X','X X        X X','   XX    XX   '];
const list=[16,24,32,48,64,128,256];
let n=6+16*list.length;
const header=Buffer.alloc(n);header.writeUInt16LE(1,2);header.writeUInt16LE(list.length,4);
const buffers=list.map((size,i)=>{
 const index=6+16*i,bytes=40+size*size*4+Math.ceil(size/32)*size*4,b=Buffer.alloc(bytes);
 header[index]=header[index+1]=size%256;header.writeUInt16LE(1,index+4);header.writeUInt16LE(32,index+6);header.writeUInt32LE(bytes,index+8);header.writeUInt32LE(n,index+12);n+=bytes;
 b.writeUInt32LE(40,0);b.writeUInt32LE(size,4);b.writeUInt32LE(size*2,8);b.writeUInt16LE(1,12);b.writeUInt16LE(32,14);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size,dx=Math.max(0,Math.abs(u-.5)-.28),dy=Math.max(0,Math.abs(v-.5)-.28);
  const on=shape[Math.floor(v*18)-4]?.[Math.floor(u*18)-2]==='X';
  b.writeUInt32LE(dx*dx+dy*dy>.046?0:on?0xff21173a:0xffb59aff,40+((size-1-y)*size+x)*4);
 }
 return b;
});
writeFileSync('Studio.ico',Buffer.concat([header,...buffers]));
