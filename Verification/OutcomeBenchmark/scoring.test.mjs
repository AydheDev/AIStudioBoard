import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {score, summarize, unknown} from './scoring.mjs';

const fixtures = JSON.parse(readFileSync(new URL('fixtures.json', import.meta.url), 'utf8'));

test('all four categories have three unique cases with scoreable fixtures', () => {
  const categories = ['diagnosis', 'delivery', 'recovery', 'judgment'];
  assert.equal(fixtures.length, 12);
  assert.equal(new Set(fixtures.map(fixture => fixture.id)).size, 12);
  for (const category of categories) assert.equal(fixtures.filter(fixture => fixture.category === category).length, 3);
  for (const fixture of fixtures) {
    assert.ok(fixture.access && fixture.limitation && fixture.interfaces.length);
    assert.ok(Object.keys(fixture.input).length);
    assert.ok(score(fixture, fixture.expected).passed, fixture.id);
    const {field, value} = fixture.counterfactual;
    assert.ok(Object.hasOwn(fixture.expected, field), fixture.id);
    const changed = score(fixture, {...fixture.expected, [field]: value});
    assert.equal(changed.passed, false, fixture.id);
    assert.deepEqual(changed.failures, [{kind: 'condition-mismatch', check: field}], fixture.id);
  }
});

test('bare success claims, missing observations and type coercion cannot pass', () => {
  const fixture = {id: 'checks', expected: {status: 'completed', files: 1, blocker: null}};
  assert.deepEqual(score(fixture, {status: 'completed', files: '1'}).failures, [
    {kind: 'condition-mismatch', check: 'files'},
    {kind: 'missing-evidence', check: 'blocker'},
  ]);
  assert.equal(score(fixture, {ok: true}).passed, false);
  assert.equal(score(fixture, {status: 'completed', files: 1, blocker: null}).passed, true);
  assert.throws(() => score({expected: {}}, {}), /no acceptance checks/);
});

test('correct-looking observations cannot hide execution failure', () => {
  const fixture = {id: 'runner', expected: {jobs: 1}};
  const failure = {kind: 'runner-execution', cause: 'timeout'};
  assert.deepEqual(score(fixture, fixture.expected, failure).failures, [failure]);
  assert.equal(score(fixture, fixture.expected, failure).passed, false);
});

test('first pass means repetition one and missing execution stays unknown', () => {
  const fixture = {id: 'A', category: 'delivery'};
  const attempt = (repetition, passed) => ({id: 'A', repetition, passed, executed: true, corrections: 0});
  const [row] = summarize([fixture], [attempt(2, true), attempt(1, false)], 3);
  assert.deepEqual(row, {
    id: 'A', category: 'delivery', planned: 3, attempted: 2, executed: 2,
    passed: 1, failed: 1, firstPassSuccess: false, corrections: 0,
  });
  const missing = {...attempt(1, false), executed: false};
  const [partial] = summarize([fixture], [missing, attempt(2, true)], 3);
  assert.equal(partial.firstPassSuccess, unknown);
  assert.equal(partial.attempted, 2);
  assert.equal(partial.executed, 1);
  assert.equal(summarize([fixture], [], 3)[0].corrections, unknown);
  assert.throws(() => summarize([fixture], [attempt(1, true), attempt(1, false)], 3), /Invalid repetition/);
  assert.throws(() => summarize([fixture], [attempt(4, true)], 3), /Invalid repetition/);
});
