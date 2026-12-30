import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {defaults, requestAccess, requestPolicy, validate} from '../../policy.mjs';
import {directWriter, requireGrant} from '../../full-access.mjs';
import {automation, runtimeAccess, verifyRuntime, goalStatus} from '../../runtime-access.mjs';
import {session, sessionArgs} from '../../session.mjs';
import {writable} from '../../integration.mjs';
import {editInTree} from '../../files.mjs';
import {mayRelay} from '../../shared.mjs';

const cwd = import.meta.dirname;
const readPolicy = {access: 'read', autonomy: 'semi', writes: false};
const readJob = {id: 'fixture', pid: 'project', phase: 'ask', policy: JSON.stringify(readPolicy)};
const readSandbox = {type: 'readOnly', networkAccess: false};

test('CLI search, sandbox and chat tool flags across current modes', () => {
  for (const [chat, write, host, mode, search] of [
    [true, false, false, 'read-only', 'disabled'],
    [false, false, false, 'read-only', 'disabled'],
    [false, true, false, 'workspace-write', 'disabled'],
    [false, true, true, 'danger-full-access', 'live']
  ]) {
    const args = sessionArgs('fixture', 'engine.cjs', cwd, chat, write, host);
    const setting = key => args.filter(arg => arg.startsWith(key + '='));
    assert.deepEqual(setting('web_search'), ['web_search="' + search + '"']);
    assert.deepEqual(setting('sandbox_mode'), ['sandbox_mode="' + mode + '"']);
    assert.deepEqual(setting('approval_policy'), ['approval_policy="never"']);
    for (const flag of ['shell_tool', 'unified_exec', 'view_image']) {
      assert.equal(args.some((value, i) => value === flag && args[i - 1] === '--disable'), chat);
    }
    if (mode === 'workspace-write') {
      assert.deepEqual(runtimeAccess(cwd, write, host).policy, {
        type: 'workspaceWrite', writableRoots: [cwd], networkAccess: false,
        excludeTmpdirEnvVar: true, excludeSlashTmp: true
      });
    }
  }
  assert.throws(() => runtimeAccess(cwd, false, true), /requires project edits/);
});

test('request parsing keeps ordinary read, chat, project grants and initiative distinct', () => {
  const ask = {type: 'new', kind: 'ask'};
  assert.equal(requestAccess(ask, defaults), 'read');
  assert.deepEqual(validate({web_search: 'live', runtimeId: 'token', grant: 'token'}), {});
  assert.equal(requestPolicy(defaults, 'ask', {autonomy: 'auto', writes: true}).autonomy, 'semi');
  assert.equal(requestPolicy(defaults, 'ask', {writes: true}).writes, false);
  assert.throws(() => requestAccess({...ask, delivery: 'full', share: true}, defaults), /local/);
  assert.throws(() => requestAccess({...ask, delivery: 'full'}, {...defaults, askAccess: 'chat'}), /Chat only/);
  assert.throws(() => requireGrant({one: () => null}, {id: 'fixture', path: cwd}, {access: 'full'}), /changed/);
  for (const autonomy of ['supervised', 'semi', 'auto']) {
    const job = {...readJob, policy: JSON.stringify({...readPolicy, writes: true, delivery: 'goal', autonomy})};
    assert.equal(writable(job), false);
    assert.equal(directWriter(job), false);
    assert.equal(goalStatus(job), 'approval');
  }
  assert.equal(goalStatus({policy: '{"access":"full"}'}), 'approval');
  assert.equal(goalStatus({policy: '{"access":"full","runtimeId":"snapshot"}'}), 'completed');
});

test('project file reader allows a local read and refuses edit or create without touching files', t => {
  const dir = mkdtempSync(join(cwd, 'read-fixture-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  writeFileSync(join(dir, 'note.txt'), 'review');
  const s = {job: () => ({...readJob, status: 'running'}), project: () => ({path: dir})};
  assert.equal(editInTree(s, 'fixture', 'read_file', {path: 'note.txt'}).text, 'review');
  for (const [path, before] of [['note.txt', 'review'], ['nested/new.txt', '']]) {
    assert.throws(() => editInTree(s, 'fixture', 'edit_file', {path, before, after: 'changed'}), /No active implementation/);
  }
  assert.throws(() => editInTree(s, 'fixture', 'read_file', {path: '../other.txt'}));
  assert.deepEqual(readdirSync(dir), ['note.txt']);
  assert.equal(readFileSync(join(dir, 'note.txt'), 'utf8'), 'review');
});

test('reloaded project grant fixture rejects moved root, revocation, replacement and corrupt metadata', t => {
  const dir = mkdtempSync(join(cwd, 'grant-fixture-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const p = {id: randomUUID(), path: dir};
  const record = {pid: p.id, root: realpathSync(dir), path: dir, id: randomUUID()};
  const filename = join(dir, 'automation-' + p.id + '.json');
  const snapshot = {access: 'full', runtimeId: record.id};
  const reload = () => requireGrant({dir}, p, snapshot);
  assert.equal(automation({dir}, p).enabled, false);
  writeFileSync(filename, JSON.stringify(record));
  assert.equal(reload().id, record.id);
  assert.throws(() => requireGrant({dir}, {...p, path: cwd}, snapshot), /invalid|changed/);
  unlinkSync(filename);
  assert.throws(reload, /changed/);
  writeFileSync(filename, JSON.stringify({...record, id: randomUUID()}));
  assert.throws(reload, /changed/);
  writeFileSync(filename, '{');
  assert.throws(reload, /invalid/);
});

// The peer supplies protocol replies in memory. No executable, thread or turn is launched.
async function exchange({saved = false, opened = {}, denied, config = {}, beforeSubmit} = {}) {
  const peer = new EventEmitter();
  peer.stdin = new PassThrough();
  peer.stdout = new PassThrough();
  peer.exitCode = 0;
  const requests = [];
  peer.stdin.on('data', chunk => {
    const m = JSON.parse(chunk);
    requests.push(m);
    if (!m.id) return;
    const replies = {
      initialize: {},
      'config/read': {config: {...config, mcp_servers: {studio: {command: 'fixture', args: []}}}},
      [saved ? 'thread/resume' : 'thread/start']: {
        thread: {id: 'original'}, sandbox: readSandbox, approvalPolicy: 'never', ...opened
      },
      'mcpServerStatus/list': {data: [{name: 'studio', tools: {inbox: {}}}]},
      'turn/start': {turn: {id: 'turn'}}
    };
    const error = m.method === denied ? 'administrative denial' : !replies[m.method] && 'unexpected method';
    const reply = error ? {error: {message: error}} : {result: replies[m.method]};
    queueMicrotask(() => peer.stdout.write(JSON.stringify({id: m.id, ...reply}) + '\n'));
  });
  let runner;
  const settled = new Promise(resolve => {
    runner = session(peer, {...readJob, saved, thread: saved ? 'original' : null, beforeSubmit}, cwd, 'fixture', event => {
      if (['turn.started', 'turn.failed'].includes(event.type)) resolve(event);
    });
  });
  try {
    return {event: await settled, requests, submitted: runner.submitted};
  } finally {
    peer.emit('close', 0);
    peer.stdout.end();
  }
}

for (const saved of [false, true]) {
  const opening = saved ? 'thread/resume' : 'thread/start';
  test(opening + ' and turn/start carry read-only policy and never approvals', async () => {
    const {requests, event} = await exchange({saved});
    assert.equal(event.type, 'turn.started');
    const thread = requests.find(m => m.method === opening).params;
    assert.equal(thread.sandbox, 'read-only');
    assert.equal(thread.approvalPolicy, 'never');
    assert.equal(thread.cwd, cwd);
    if (saved) assert.equal(thread.threadId, 'original');
    const turn = requests.find(m => m.method === 'turn/start').params;
    assert.deepEqual(turn.sandboxPolicy, readSandbox);
    assert.equal(turn.approvalPolicy, 'never');
    assert.equal(turn.cwd, cwd);
  });
  test(opening + ' denial, mismatch and pre-submit revocation stop before a turn', async () => {
    for (const [options, error] of [
      [{denied: opening}, /administrative denial/],
      [{opened: {sandbox: {type: 'dangerFullAccess'}}}, /permissions mismatch/],
      [{opened: {sandbox: {type: 'unknownPolicy'}}}, /permissions mismatch/],
      [{opened: {sandbox: {...readSandbox, networkAccess: true}}}, /permissions mismatch/],
      [{opened: {approvalPolicy: 'on-request'}}, /permissions mismatch/],
      [{beforeSubmit() { throw Error('fixture grant revoked'); }}, /fixture grant revoked/],
      ...(saved ? [[{opened: {thread: {id: 'different'}}}, /identity/]] : [])
    ]) {
      const {event, requests, submitted} = await exchange({saved, ...options});
      assert.equal(event.type, 'turn.failed');
      assert.match(event.error, error);
      assert.equal(submitted, false);
      assert.deepEqual(requests.filter(m => ['thread/start', 'thread/resume', 'turn/start'].includes(m.method)).map(m => m.method), [opening]);
    }
  });
}

test('characterized gaps: current verifier accepts absent network, wider roots and contradictory search config', async () => {
  assert.doesNotThrow(() => verifyRuntime({sandbox: {type: 'readOnly'}, approvalPolicy: 'never'}, readSandbox));
  const write = runtimeAccess(cwd, true).policy;
  assert.doesNotThrow(() => verifyRuntime({
    sandbox: {...write, writableRoots: [join(cwd, '..')], excludeSlashTmp: false}, approvalPolicy: 'never'
  }, write));
  assert.equal((await exchange({config: {web_search: 'live'}})).event.type, 'turn.started');
  const follow = {...readJob, saved: true, thread: 'original', follow: 'previous'};
  assert.equal(mayRelay(follow), true);
  assert.equal(mayRelay({...follow, policy: '{"access":"chat"}'}), false);
});
