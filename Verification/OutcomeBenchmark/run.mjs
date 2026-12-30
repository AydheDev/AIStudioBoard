import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {baseline, benchmark, dependencies, profileEnvironment, repo, repetitions, sandboxArgs} from './runner-config.mjs';
import {score, summarize, unknown} from './scoring.mjs';

const fixturePath = join(benchmark, 'fixtures.json');
const fixtureBytes = readFileSync(fixturePath);
const fixtures = JSON.parse(fixtureBytes);
const root = join(benchmark, '.runs');
const argv = process.argv.slice(2);
if (argv.length > 1 || (argv.length === 1 && !/^--output=[a-zA-Z0-9_-]+\.json$/.test(argv[0]))) {
  throw Error('Usage: node Verification/OutcomeBenchmark/run.mjs [--output=results.json]');
}
if (Number(process.versions.node.split('.')[0]) < 26) throw Error('Node.js 26 or newer is required for the network permission boundary');
const output = argv[0] ? join(benchmark, argv[0].slice('--output='.length)) : join(root, 'latest.json');
if (['fixtures.json', 'package.json', 'package-lock.json'].includes(basename(output).toLowerCase())) {
  throw Error('Use a dedicated JSON results filename');
}
if (fixtures.length !== 12 || new Set(fixtures.map(fixture => fixture.id)).size !== 12) {
  throw Error('Expected twelve distinct fixtures');
}

mkdirSync(root, {recursive: true});
const rootReal = realpathSync(root);
if (dirname(rootReal) !== realpathSync(benchmark) || basename(rootReal) !== '.runs') {
  throw Error('Run directory must resolve inside OutcomeBenchmark');
}
const suite = mkdtempSync(join(rootReal, 'suite-'));
function dispose(path, parent) {
  const actual = realpathSync(path);
  if (dirname(actual) !== parent || relative(parent, actual).startsWith('..')) {
    throw Error('Disposable directory resolved outside its suite');
  }
  rmSync(actual, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function gitBytes(...args) {
  return execFileSync('git', ['-C', repo, ...args], {
    windowsHide: true, env: {...process.env, GIT_OPTIONAL_LOCKS: '0'},
  });
}
const git = (...args) => gitBytes(...args).toString('utf8').trim();

function freeze() {
  const filenames = git('ls-tree', '--name-only', baseline).split(/\r?\n/)
    .filter(name => name.endsWith('.mjs') && !name.endsWith('.test.mjs'));
  if (!filenames.includes('engine.mjs')) throw Error('Frozen tree is missing the engine source');
  const source = join(suite, 'baseline');
  mkdirSync(source);
  const files = {};
  for (const name of filenames) {
    if (!/^[a-z0-9][a-z0-9.-]*\.mjs$/.test(name)) throw Error(`Invalid frozen source path ${name}`);
    const file = join(source, name);
    writeFileSync(file, gitBytes('cat-file', 'blob', `${baseline}:${name}`), {flag: 'wx'});
    files[name] = sha256(readFileSync(file));
  }
  return {source, files};
}
function installedVersions() {
  const pkg = JSON.parse(git('show', baseline + ':package.json'));
  return Object.fromEntries(Object.entries(pkg.dependencies).map(([name, version]) => {
    const installed = JSON.parse(readFileSync(join(dependencies, name, 'package.json'), 'utf8')).version;
    if (installed !== version) throw Error(`Installed ${name} is ${installed}. Frozen baseline expects ${version}`);
    return [name, installed];
  }));
}
function runCase(fixture, repetition, source) {
  const profile = mkdtempSync(join(suite, `${fixture.id}-r${repetition}-`));
  const env = profileEnvironment(profile);
  const start = performance.now();
  const child = spawnSync(process.execPath, [
    ...sandboxArgs(profile, true), join(benchmark, 'worker.mjs'), source, profile, fixture.id,
  ], {env, cwd: profile, encoding: 'utf8', timeout: 35_000, windowsHide: true});
  const elapsedMs = Math.round(performance.now() - start);
  let measurement, executionFailure;
  try {
    if (child.error || child.status !== 0) throw Error(child.error?.message ?? `Exit ${child.status ?? child.signal}`);
    measurement = JSON.parse(child.stdout);
    executionFailure = measurement.executionFailure;
  } catch (error) {
    executionFailure = {kind: 'runner-execution', cause: `${error.message}\n${child.stderr ?? ''}`.trim()};
  }
  const scored = score(fixture, measurement?.observed, executionFailure);
  const {field, value, purpose} = fixture.counterfactual;
  const control = score(fixture, {...fixture.expected, [field]: value});
  const controlRejected = !control.passed && control.failures.length === 1 && control.failures[0].check === field;
  const counterfactual = {evidence: 'synthetic', field, value, purpose, rejected: controlRejected};
  const result = {
    id: fixture.id,
    repetition,
    profile: basename(profile),
    executed: Boolean(measurement),
    ...scored,
    counterfactual,
    elapsedMs,
    scenarioElapsedMs: measurement?.scenarioElapsedMs ?? unknown,
    activeWorkerCpuMs: measurement?.activeWorkerCpuMs ?? unknown,
    activeAgentMs: unknown,
    corrections: measurement ? 0 : unknown,
    ownerEffort: measurement?.effort ?? unknown,
    liveOwnerEffort: unknown,
    liveApprovals: 0,
    usage: {providerRequests: 0, modelTokensUsed: 0, liveTokenCost: unknown},
  };
  if (!controlRejected) {
    result.passed = false;
    result.failures.push({kind: 'scoring-control', check: field});
  }
  dispose(profile, suite);
  console.log(`${fixture.id} ${repetition}/${repetitions} ${result.passed ? 'PASS' : 'FAIL'} ${elapsedMs} ms`);
  for (const failure of result.failures) console.log(`  ${failure.kind} ${failure.check ?? failure.cause}`);
  return result;
}

const started = new Date().toISOString();
try {
  if (!isAbsolute(output) || ![rootReal, realpathSync(benchmark)].includes(realpathSync(dirname(output)))) {
    throw Error('Results path must resolve inside OutcomeBenchmark');
  }
  const installed = installedVersions();
  const frozen = freeze();
  const attempts = [];
  for (let repeat = 1; repeat <= repetitions; repeat++) {
    for (const fixture of fixtures) attempts.push(runCase(fixture, repeat, frozen.source));
  }
  const summary = summarize(fixtures, attempts, repetitions);
  const results = {
    schema: 1,
    started,
    finished: new Date().toISOString(),
    baseline,
    frozenSource: {method: 'Byte-for-byte git cat-file copies of baseline root modules, no Git writes', sha256: frozen.files},
    fixtureSha256: sha256(fixtureBytes),
    benchmarkSha256: Object.fromEntries([
      'run.mjs', 'worker.mjs', 'scenarios.mjs', 'processes.mjs', 'runner-config.mjs', 'scoring.mjs', 'scoring.test.mjs',
    ].map(name => [name, sha256(readFileSync(join(benchmark, name)))])),
    runner: {
      name: 'sb01-fixture-runner/1.0.0', node: process.version, platform: process.platform, arch: process.arch,
      installed, git: git('--version'), model: 'none', scriptedModelIdentifier: 'sb01-inert (D02 only)',
    },
    isolation: 'A fresh process and disposable profile per case and repetition. Child CLI lookup has an empty PATH and fixture home paths. Node permissions deny networking and restrict filesystem writes to each profile. Frozen engine and MCP subprocesses also have child-process permission disabled.',
    evidence: {
      automated: 'Baseline Studio code, local engine IPC, local Studio MCP, SQLite and local fixture files as listed by case.',
      synthetic: 'Seeded jobs, requests, answers, timestamps and reports; D02 inert app-server peer; scoring counterfactuals.',
      live: {status: 'pending', observedAgentRuns: 0, agentPerformance: unknown, externalServices: 0, guestRuns: 0},
    },
    timing: 'elapsedMs is per-case worker process wall time. scenarioElapsedMs is timed fixture execution in the worker. activeWorkerCpuMs excludes engine and MCP subprocess CPU. Active agent time is unknown.',
    corrections: 'No automated retries or adjustments to failed benchmark attempts. Scripted alternate inputs are fixed scenario steps.',
    cases: fixtures.map(({id, category, title, interfaces, access, limitation, synthetic}) => ({
      id, category, title, interfaces, access, limitation, synthetic: synthetic ?? 'Scripted fixture inputs',
    })),
    summary, attempts,
  };
  const resultFile = join(suite, 'results.json');
  writeFileSync(resultFile, JSON.stringify(results, null, 2) + '\n', {flag: 'wx'});
  renameSync(resultFile, output);
  const passes = attempts.filter(attempt => attempt.passed).length;
  console.log(`${passes}/${attempts.length} passed. Results: ${relative(repo, output)}`);
  if (passes !== fixtures.length * repetitions) process.exitCode = 1;
} finally {
  dispose(suite, rootReal);
}
