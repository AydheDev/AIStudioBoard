import {EventEmitter} from 'node:events';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {withEngine, withMcp} from './processes.mjs';

const savedThread = 'sb01-director-chat';
const stopped = (message, pattern) => pattern.test(message?.error ?? message?.message ?? '');

function rejection(operation, pattern) {
  try { operation(); }
  catch (error) {
    if (pattern.test(error.message)) return true;
    throw error;
  }
  return false;
}

export async function context(source, profile) {
  const load = name => import(pathToFileURL(join(source, name + '.mjs')).href);
  const {open} = await load('store');
  return {
    load, profile,
    store(fn) {
      const store = open(profile);
      try { return fn(store); }
      finally { store.db.close(); }
    },
    engine: exercise => withEngine(source, profile, exercise),
    mcp: (job, exercise) => withMcp(source, profile, job, exercise),
  };
}

export const scenarios = {
  async 'D01'({load}, {jobs, dependencies, target, changedParent}) {
    const {explainWaits} = await load('network');
    const diagnose = rows => explainWaits(rows, dependencies).find(job => job.id === target).wait;
    return {
      nextAction: diagnose(jobs),
      changedCondition: diagnose(jobs.map(job => job.id === changedParent ? {...job, status: 'approval'} : job)),
    };
  },

  async 'D02'({load, profile}, input) {
    const {session} = await load('session');
    async function run(sandbox) {
      const peer = new EventEmitter();
      peer.stdin = new PassThrough();
      peer.stdout = new PassThrough();
      peer.exitCode = 0;
      const requests = [];
      const events = [];
      let failure = null;
      const responses = {
        initialize: {},
        'config/read': {config: {mcp_servers: {studio: {command: 'inert', args: []}}}},
        'thread/start': {thread: {id: input.thread}, sandbox, approvalPolicy: 'never'},
        'mcpServerStatus/list': {data: [{name: 'studio', tools: {inbox: {}}}]},
        'turn/start': {turn: {id: input.turn}},
        'turn/steer': {turnId: input.turn},
      };
      peer.stdin.on('data', line => {
        const request = JSON.parse(line);
        requests.push(request);
        if (request.id) queueMicrotask(() => peer.stdout.write(
          JSON.stringify({id: request.id, result: responses[request.method]}) + '\n'
        ));
      });
      const runner = session(peer, {
        id: 'sb01-permissions', phase: 'ask', model: input.model, effort: input.effort,
        policy: '{"access":"read"}',
      }, profile, input.brief, event => events.push(event));
      try { await runner.steer(input.steer); }
      catch (error) { failure = error.message; }
      finally { peer.emit('close', 0); }
      const turns = requests.filter(request => request.method === 'turn/start');
      return {
        starts: turns.length,
        submitted: runner.submitted,
        verifiedAccess: events.find(event => event.type === 'runtime.verified')?.mode ?? null,
        request: turns.map(({params}) => ({
          model: params.model, effort: params.effort, sandbox: params.sandboxPolicy,
          approval: params.approvalPolicy, brief: params.input[0].text,
        })),
        refused: stopped(
          {message: events.find(event => event.type === 'turn.failed')?.error},
          /^Codex permissions mismatch/
        ),
        steerRejected: failure !== null,
      };
    }
    return {matching: await run(input.sandbox), changedNetwork: await run({...input.sandbox, networkAccess: true})};
  },

  async 'D03'({store, mcp}, input) {
    const jobs = store(s => {
      const pid = s.addProject('Fixture alpha');
      const other = s.addProject('Fixture beta');
      const add = (project, title, body) => {
        const id = s.create(project, 'Reviewer', title, 'Synthetic report');
        s.q("UPDATE jobs SET status='completed',result=? WHERE id=?", body, id);
        return id;
      };
      const local = add(pid, input.localTitle, input.localBody);
      const foreign = add(other, input.foreignTitle, input.foreignBody);
      const reader = s.create(pid, 'Reviewer', 'Read scoped context', 'Inspect', null, 'custom', null, {policy: '{"access":"read"}'});
      const chat = s.create(pid, 'Reviewer', 'Chat only', 'Inspect', null, 'custom', null, {policy: '{"access":"chat"}'});
      s.q("UPDATE jobs SET status='running' WHERE id IN (?,?)", reader, chat);
      return {local, foreign, reader, chat};
    });
    const readOnly = await mcp(jobs.reader, async ({call}) => {
      const listed = await call('project_context');
      const local = await call('project_context', {id: jobs.local});
      const foreign = await call('project_context', {id: jobs.foreign});
      return {
        listed: listed.value?.reports.map(report => report.title),
        local: local.value,
        foreignDenied: stopped(foreign, /^Project context unavailable/),
      };
    });
    return {readOnly, chatListsContext: await mcp(jobs.chat, async ({names}) => (await names()).includes('project_context'))};
  },

  async 'L01'({load, store, engine}, input) {
    const {dispatch} = await load('execution');
    const roots = store(s => {
      function seed(title, received) {
        const root = s.create('lab', 'Studio Director', title, input.brief, null, 'route', null,
          {cap: 2, policy: '{"access":"read"}'});
        s.q('UPDATE jobs SET saved=1,thread=? WHERE id=?', savedThread, root);
        const manager = dispatch(s, s.job(root), input.brief);
        s.q("UPDATE jobs SET phase='collect',status='completed',received=?,result=? WHERE id=?",
          received, input.managerReport, manager);
        return root;
      }
      return [seed('Deliver completed report', 1), seed('Reject unchecked report', 0)];
    });
    const inspect = board => roots.map(id => {
      const job = board.jobs.find(job => job.id === id);
      return {
        status: job.status, report: job.result, received: job.received, threadRetained: job.thread === savedThread,
        managerCount: board.jobs.filter(other => other.lead === id).length,
        deliveryEvents: board.events.filter(event => event.job === id && event.kind === 'ready').length,
      };
    });
    const delivered = await engine(async ({waitFor}) => inspect(await waitFor(board =>
      board.type === 'board' && roots.every(id => board.jobs.some(job =>
        job.id === id && !['waiting', 'queued'].includes(job.status)))
    )));
    const reopened = await engine(({initial}) => inspect(initial));
    return {delivered, reopened};
  },

  async 'L02'({store, mcp}, input) {
    const ids = store(s => {
      const lead = s.create('lab', 'Project manager', 'Check release', 'Coordinate', null, 'director', null,
        {cap: 2, policy: '{"access":"read"}'});
      s.q("UPDATE jobs SET status='running' WHERE id=?", lead);
      s.communicate(lead, 'assign_work', {tasks: input.tasks});
      const [writer, reader] = s.expand(lead, 'Plan ready');
      s.q("UPDATE jobs SET status='running' WHERE id IN (?,?)", writer, reader);
      return {writer, reader};
    });
    const early = await mcp(ids.reader, ({call}) => call('read_handoff'));
    const publish = await mcp(ids.writer, ({call}) => call('publish_handoff', {content: input.content}));
    const immature = await mcp(ids.reader, ({call}) => call('read_handoff'));
    const beforeCompletion = store(s => s.job(ids.reader).received);
    store(s => s.q("UPDATE jobs SET status='completed' WHERE id=?", ids.writer));
    const later = await mcp(ids.reader, async ({call}) => {
      const first = await call('read_handoff');
      const repeated = await call('read_handoff');
      return {first: first.value, repeated: repeated.value};
    });
    return {
      publish: publish.value,
      rejectedBeforePublish: stopped(early, /^No completed handoff/),
      rejectedWhileWriterRunning: stopped(immature, /^No completed handoff/),
      beforeCompletion, ...later,
      stored: store(s => ({
        received: s.job(ids.reader).received,
        readEvents: s.one("SELECT count(*) AS n FROM events WHERE job=? AND target=? AND kind='read'", ids.reader, ids.writer).n,
        dependencyCount: s.parents(ids.reader).length,
      })),
    };
  },

  async 'L03'({load, store}, input) {
    const {requestKey, checkDuplicate} = await load('delivery');
    const {validateFiles, saveFiles, jobFiles} = await load('attachments');
    function submit(s, body) {
      const files = validateFiles([{name: input.name, body, kind: 'text'}]);
      const key = requestKey({brief: input.brief, files, delivery: 'read'}, 'route', 'read');
      return s.tx(() => {
        checkDuplicate(s, 'lab', null, key);
        const id = s.create('lab', 'Studio Director', 'Check attachment', input.brief, null, 'route', null, {cap: 1});
        s.q('UPDATE jobs SET requestKey=? WHERE id=?', key, id);
        saveFiles(s, id, files);
        return id;
      });
    }
    const original = store(s => submit(s, input.original));
    const duplicateRejected = store(s => rejection(() => submit(s, input.original), /already on the board/));
    const afterDuplicate = store(s => [
      s.one('SELECT count(*) AS n FROM jobs').n,
      s.one('SELECT count(*) AS n FROM attachments').n,
    ]);
    const changed = store(s => submit(s, input.changed));
    const repeated = store(s => {
      s.q("UPDATE jobs SET status='completed' WHERE id=?", original);
      return submit(s, input.original);
    });
    return store(s => ({
      duplicateRejected, afterDuplicate,
      bodies: [original, changed, repeated].map(id => jobFiles(s, s.job(id))[0]?.body),
      jobs: s.one('SELECT count(*) AS n FROM jobs').n,
      attachmentRows: s.one('SELECT count(*) AS n FROM attachments').n,
      distinctJobs: new Set([original, changed, repeated]).size,
      distinctRequestKeys: s.one('SELECT count(DISTINCT requestKey) AS n FROM jobs').n,
    }));
  },

  async 'R01'({store, engine}, input) {
    const seeded = store(s => {
      const pid = s.addProject('Fixture recovery');
      return input.jobs.map(({role, dispatched}) => {
        const id = s.create(pid, role, input.title, input.brief, null, 'worker', null,
          {policy: '{"access":"full","runtimeId":"fixture-only"}'});
        s.q("UPDATE jobs SET status='running',dispatched=?,saved=1,thread=? WHERE id=?", dispatched, role, id);
        return {id, thread: role};
      });
    });
    function inspect(board) {
      return seeded.map(({id, thread}) => {
        const job = board.jobs.find(job => job.id === id);
        return {
          status: job.status, activity: job.activity, sameThread: thread === job.thread, retryScheduled: job.retryAt > 0,
          reconnects: board.events.filter(event => event.job === id && event.kind === 'reconnect:worker').length,
          turns: board.events.filter(event => event.job === id && event.kind === 'turn').length,
        };
      });
    }
    const first = await engine(({initial}) => inspect(initial));
    const reopened = await engine(({initial}) => inspect(initial));
    return {first, reopened, jobs: store(s => s.one('SELECT count(*) AS n FROM jobs').n)};
  },

  async 'R02'({load, store, engine}, input) {
    const {initializeTeam, openedChat} = await load('team');
    const {queueGuidance} = await load('conversations');
    const {validateFiles, saveFiles} = await load('attachments');
    const ids = store(s => {
      initializeTeam(s);
      const previous = s.create('lab', 'Studio Director', 'Original Director', 'Earlier goal', null, 'route', null, {cap: 2});
      openedChat(s, s.job(previous), savedThread);
      s.q("UPDATE jobs SET status='review' WHERE id=?", previous);
      return [false, true].map(started => {
        const id = s.create('lab', 'Studio Director', 'Old reply', input.legacyBrief, null, 'custom', null,
          {policy: '{"access":"read"}'});
        s.q("UPDATE jobs SET status='waiting',lockCount=7,retryAt=?,saved=1,thread=?,follow=?,contactFor=? WHERE id=?",
          input.futureRetryAt, savedThread, previous, previous, id);
        if (started) s.event(id, 'turn', 'Seeded turn acknowledgement');
        else {
          queueGuidance(s, id, 'lab', input.guidance);
          saveFiles(s, id, validateFiles([input.file]));
        }
        return id;
      });
    });
    const request = id => ({type: 'attachment', goalReview: true, pid: 'lab', thread: savedThread, id});
    const inspect = board => ids.map(id => {
      const job = board.jobs.find(job => job.id === id);
      return {
        status: job.status, bridge: job.bridge, retryAt: job.retryAt,
        reviewEvents: board.events.filter(event => event.job === id && event.kind === 'goalReview').length,
        children: board.jobs.filter(other => other.lead === id).length,
      };
    });
    const first = await engine(async ({initial, command}) => {
      const draft = await command(request(ids[0]), message => message.type === 'goalDraft');
      const rejected = await command(request(ids[1]), message => message.type === 'goalDraft');
      return {
        state: inspect(initial),
        draft: {brief: draft.brief, files: draft.files?.map(({name, body}) => ({name, body}))},
        startedDraftRejected: stopped(rejected, /^This saved goal or the main Director changed/),
      };
    });
    return {first, reopened: await engine(({initial}) => inspect(initial))};
  },

  async 'R03'({load, store, engine, mcp}, input, effort) {
    const {holdQuestion} = await load('delivery');
    const {guidance} = await load('conversations');
    const {jobFiles} = await load('attachments');
    const id = store(s => {
      const id = s.create('lab', 'Builder', 'Need a compatibility target', 'Wait for one owner answer', null, 'worker', null,
        {policy: '{"access":"read"}'});
      s.q("UPDATE jobs SET status='running',saved=1,thread=? WHERE id=?", input.thread, id);
      return id;
    });
    const asked = await mcp(id, async ({call}) => ({
      first: (await call('ask_owner', {question: input.question})).value?.sent,
      duplicateRejected: stopped(await call('ask_owner', {question: input.question}), /^Ask one blocking question/),
    }));
    const held = store(s => holdQuestion(s, id, input.holdMessage));
    const answers = await engine(async ({initial, command}) => {
      const answer = {type: 'answerOwner', id, pid: 'lab', thread: input.thread, questionSeq: 1, body: input.answer,
        files: [input.file]};
      const reply = request => command(request, message => message.type === 'accepted' && message.action === 'answerOwner');
      effort.scriptedStaleOrRepeatedOwnerActionsSent++;
      const stale = await reply({...answer, questionSeq: 0});
      effort.scriptedOwnerAnswersSent++;
      const valid = await reply(answer);
      effort.scriptedStaleOrRepeatedOwnerActionsSent++;
      const duplicate = await reply(answer);
      return {
        heldOnOpen: initial.jobs.find(job => job.id === id).status,
        staleRejected: stopped(stale, /^This question has changed/),
        accepted: valid.type === 'accepted' && valid.id === id,
        duplicateRejected: stopped(duplicate, /^This question has changed/),
      };
    });
    return store(s => {
      const job = s.job(id);
      return {asked, held, answers, final: {
        thread: job.thread, status: job.status, question: job.question,
        answerRetained: guidance(s, id).includes(input.answer),
        attachments: jobFiles(s, job).map(({body}) => body),
        questionEvents: s.one("SELECT count(*) AS n FROM events WHERE kind='question'").n,
        answerEvents: s.one("SELECT count(*) AS n FROM events WHERE kind='guidance'").n,
        jobs: s.one('SELECT count(*) AS n FROM jobs').n,
      }};
    });
  },

  async 'J01'({store, engine}, input, effort) {
    const id = store(s => {
      const id = s.create('lab', 'Studio Director', input.title, 'Review output', null, 'wrap');
      s.q("UPDATE jobs SET status='approval',attempt=?,result=? WHERE id=?", input.attempt, input.report, id);
      return id;
    });
    const attempt = await engine(async ({command}) => {
      const approve = attempt => command({type: 'approve', id, attempt},
        message => message.type === 'accepted' && message.action === 'approve');
      effort.scriptedStaleOrRepeatedOwnerActionsSent++;
      const stale = await approve(input.attempt - 1);
      const afterStale = store(s => ({status: s.job(id).status, notes: s.one('SELECT count(*) AS n FROM memory').n}));
      effort.scriptedCurrentApprovalsSent++;
      const valid = await approve(input.attempt);
      effort.scriptedStaleOrRepeatedOwnerActionsSent++;
      const repeat = await approve(input.attempt);
      return {staleRejected: stopped(stale, /^Review the current proposal/), afterStale,
        validAcknowledged: valid.type === 'accepted',
        repeatRejected: stopped(repeat, /^This action is no longer available/)};
    });
    return store(s => ({
      attempt,
      status: s.job(id).status,
      result: s.job(id).result,
      notes: s.all('SELECT body FROM memory').map(row => row.body),
      acceptedEvents: s.one("SELECT count(*) AS n FROM events WHERE body='Goal accepted by owner'").n,
    }));
  },

  async 'J02'({store, mcp, profile}, input) {
    const artifact = join(profile, input.artifact);
    writeFileSync(artifact, JSON.stringify({total: input.writtenTotal}));
    const actual = JSON.parse(readFileSync(artifact, 'utf8')).total;
    const lead = store(s => {
      const lead = s.create('lab', 'Project manager', 'Verify submission', input.brief, null, 'collect', null,
        {policy: '{"access":"full","runtimeId":"fixture-only"}'});
      const child = s.create('lab', 'Builder', 'Write artifact', input.brief, null, 'worker', null, {lead});
      s.q("UPDATE jobs SET status='failed',result=? WHERE id=?", input.claim, child);
      s.q("UPDATE jobs SET status='running' WHERE id=?", lead);
      return lead;
    });
    const verification = await mcp(lead, async ({call}) => {
      const claim = {outcome: 'verified', evidence: input.claim};
      const premature = await call('record_verification', claim);
      const collected = await call('collect_work');
      const contradicted = await call('record_verification', claim);
      const verdict = actual === input.requiredTotal ? 'verified' : 'blocked';
      const evidence = `${input.artifact} contains ${actual}. Required total is ${input.requiredTotal}.`;
      const recorded = await call('record_verification', {outcome: verdict, evidence});
      return {
        prematureRejected: stopped(premature, /^Collect the results/),
        collected: collected.value?.map(({status, result}) => ({status, result})),
        unsupportedSuccessRejected: stopped(contradicted, /^Resolve failed tasks/),
        recorded: recorded.value,
      };
    });
    return store(s => ({
      actual, verification,
      persisted: JSON.parse(s.job(lead).verification),
      verificationEvents: s.one("SELECT count(*) AS n FROM events WHERE kind='verification'").n,
    }));
  },

  async 'J03'({load}, input) {
    const {canShare, contract} = await load('continuity');
    const {specialistPolicy} = await load('allocation');
    function worker({role, outputs, lead = 'fixture-lead'}) {
      const task = {role, outputs};
      const policy = specialistPolicy({access: 'full', runtimeId: 'fixture-only'}, task, [task]);
      return {role, pid: 'fixture-project', phase: 'worker', lead, policy: JSON.stringify(policy)};
    }
    const anchor = worker(input.anchor);
    return {
      decisions: input.candidates.map(candidate => ({role: candidate.role, shared: canShare(anchor, worker(candidate))})),
      scopeRetained: contract(anchor).includes(JSON.stringify(input.anchor.outputs)),
    };
  },
};
