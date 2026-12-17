import MarkdownIt from 'markdown-it';

// Chat output is untrusted. Keep formatting, but no navigation, HTML or remote assets.
const md=new MarkdownIt({html:false,linkify:false,breaks:true,maxNesting:18});
md.renderer.rules.link_open=()=>'<span class="reference">';
md.renderer.rules.link_close=()=>'</span>';
md.renderer.rules.image=(tokens,i)=>md.utils.escapeHtml(tokens[i].content);
md.renderer.rules.table_open=()=>'<div class="tableWrap" tabindex="0"><table>';
md.renderer.rules.table_close=()=>'</table></div>';
const cache=new Map();
export function format(text){
 const s=String(text??'');
 if(cache.has(s))return cache.get(s);
 const html=md.render(s);
 if(cache.size>=40)cache.delete(cache.keys().next().value);
 if(s.length<=32000)cache.set(s,html);
 return html;
}
