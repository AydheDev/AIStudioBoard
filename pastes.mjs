// Only automatic clipboard documents participate. User-selected .md files are text.
export const maxContext=2000;
export const maxBytes=20*1024*1024;
export const separator='\n\n';
export function appendPaste(files,body,name='Pasted text 1.md'){
 const prior=files.findLast(f=>f.kind==='paste');
 const size=new TextEncoder().encode(body).length;
 if(prior)return files.map(f=>f===prior?{...f,body:f.body+separator+body,size:f.size+separator.length+size}:f);
 let n=1;
 while(files.some(f=>f.name===name))name='Pasted text '+(++n)+'.md';
 return [...files,{name,kind:'paste',body,size}];
}
