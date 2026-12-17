import test from 'node:test';
import assert from 'node:assert/strict';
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
