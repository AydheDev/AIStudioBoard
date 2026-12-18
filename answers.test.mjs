import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEvents} from './monitor.mjs';
import {format} from './answers.mjs';
test('Chat answers render headings, tables, lists and code',()=>{
 const html=format('## Changes\n\n| File | Change |\n|---|---|\n| `launch.js` | **Fixed** |\n\n- Check\n\n~~~js\nconsole.log(1)\n~~~');
 for(const t of ['h2','table','th','td','strong','code','ul','pre'])assert.ok(html.includes('<'+t+'>'),t);
});
test('Chat answers cannot insert commands, navigate, or load images',()=>{
 const html=format('<button data-approve="1">Accept</button>\n\n[link](https://example.org) ![<script>](https://example.org/x)\n\n</script><img src=x> [x](javascript:alert(1))');
 assert.doesNotMatch(html,/<\/?(?:button|a|img|script)\b|href=|src="/i);
 assert.match(html,/&lt;button/);
});

test('a monitored ChatGPT answer keeps a table and bold text beyond the preview boundary',()=>{
 const message='**Roster**\n\n| Agent | Status |\n|---|---|\n'+
   Array.from({length:8},(_,i)=>'| ACE-0'+(i+1)+' | Created |').join('\n')+
   '\n\n'+ 'A paragraph. '.repeat(40)+'\n\n**Awaiting approval**\n\n~~~js\n  a();\n~~~';
 const {note}=parseEvents(JSON.stringify({timestamp:new Date().toISOString(),type:'response_item',
  payload:{type:'message',phase:'final_answer',role:'assistant',content:[{type:'output_text',text:message}]}}));
 const html=format(note);
 assert.equal(html.match(/<td>/g)?.length,16);
 assert.match(html,/<p><strong>Awaiting approval<\/strong><\/p>/);
 assert.ok(html.includes('  a();\n</code>'));
});
