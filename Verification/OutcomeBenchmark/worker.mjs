import {isAbsolute, join} from 'node:path';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {benchmark} from './runner-config.mjs';
import {context, scenarios} from './scenarios.mjs';

const [source, profile, id] = process.argv.slice(2);
if (!isAbsolute(source) || !isAbsolute(profile) || process.env.STUDIO_BOARD_DATA !== profile ||
    !process.permission || process.permission.has('net') ||
    process.permission.has('fs.write', benchmark) || !process.permission.has('fs.write', profile)) {
  throw Error('A private, write-scoped, network-disabled Node profile is required');
}
const fixture = JSON.parse(readFileSync(join(benchmark, 'fixtures.json'), 'utf8')).find(fixture => fixture.id === id);
const effort = {
  scriptedOwnerAnswersSent: 0,
  scriptedCurrentApprovalsSent: 0,
  scriptedStaleOrRepeatedOwnerActionsSent: 0,
};
const start = performance.now();
const cpu = process.cpuUsage();
let observed, executionFailure;
try {
  observed = await scenarios[id](await context(source, profile), fixture.input, effort);
} catch (error) {
  executionFailure = {kind: 'scenario-execution', cause: error.stack ?? String(error)};
}
const {user, system} = process.cpuUsage(cpu);
process.stdout.write(JSON.stringify({
  observed, executionFailure, effort,
  scenarioElapsedMs: Math.round(performance.now() - start),
  activeWorkerCpuMs: (user + system) / 1000,
}) + '\n');
