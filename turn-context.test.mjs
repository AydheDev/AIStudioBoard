import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {open} from './store.mjs';
import {turnContext} from './turn-context.mjs';
import {sharedInput,desktopTurns} from './shared.mjs';
import {directorContext} from './execution.mjs';
const brief='Balance the game. '+'.'.repeat(4880)+' Include graphics options, models and audio.';
const ask={phase:'ask',brief,title:brief.slice(0,75),role:'Studio Director',thread:'saved',policy:JSON.stringify({access:'full',runtimeId:'fixture',autonomy:'auto'})};
test('ordinary requests carry no title copy, notes, past reports or unrelated controls',()=>{
 const {instructions,details}=turnContext(ask,{path:'D:/Example'},{});
 assert.equal(details,'');
 assert.ok(instructions.length<=400);
 assert.doesNotMatch(instructions,/Guesthouse|VMs?|balance|prior assignments|game/i);
 assert.match(turnContext(ask,{},null,{guests:true}).instructions,/guesthouse_/);
 assert.deepEqual(sharedInput({...ask,desktop:true,context:'unrelated team report'}).map(i=>i.text),[brief]);
 assert.equal(sharedInput(ask)[0].text,brief);
 assert.ok(sharedInput(ask)[1].text.length<450);
});
test('old prefixed prompts and recognized turn ids never appear as extra messages, long external requests stay intact',()=>{
 const turn=(id,text)=>({id,startedAt:1,items:[{type:'userMessage',content:[{type:'text',text}]}]});
 const old='Guesthouse unavailable for this turn. Studio Board · Studio Director · title\nUse only studio MCP for coordination. '+'x'.repeat(8200)+brief;
 const long='😀'.repeat(4200)+' final request';
 const visible=desktopTurns([turn('old',old),turn('mine',brief),turn('other',long)],new Set(['mine']));
 assert.deepEqual(visible.map(t=>t.brief),[long]);
});
test('notes and reports are retrieved on demand, scoped to the project and denied to chat-only work',t=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-reference-')),s=open(dir);
 t.after(()=>{s.db.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 const pid=s.addProject('Test'),id=s.create(pid,'Director','Title','Hello',null,'ask');
 s.q("UPDATE jobs SET status='running' WHERE id=?",id);
 s.q("INSERT INTO memory VALUES('note',?,?,'Owner',1)",pid,'a'.repeat(2400)+'tail');
 s.q("INSERT INTO memory VALUES('other','lab','private','Owner',1)");
 const ctx=args=>s.communicate(id,'project_context',args);
 assert.deepEqual(ctx().notes.map(x=>x.id),['note']);
 assert.equal(ctx({id:'note',offset:ctx({id:'note'}).next}).body,'tail');
 assert.throws(()=>ctx({id:'other'}));
 s.q('UPDATE jobs SET policy=? WHERE id=?',JSON.stringify({access:'chat'}),id);
 assert.throws(()=>ctx(),/Chat only/);
});
test('a rewritten manager brief retains the full owner request without duplicating an unchanged one',async()=>{
 const s={job:()=>({...ask,phase:'wrap',pid:'a',id:'lead'}),all:()=>[]};
 const manager={lead:'lead',pid:'a',brief:'Summary'};
 const offline=async()=>{throw Error('offline')};
 assert.ok((await directorContext(s,manager,offline)).includes(brief));
 assert.equal(await directorContext(s,{...manager,brief},offline),'');
});
