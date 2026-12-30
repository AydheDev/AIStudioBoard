import {isDeepStrictEqual} from 'node:util';

export const unknown = 'unknown';

export function score(fixture, observed = {}, executionFailure = null) {
  const checks = Object.entries(fixture.expected).map(([name, expected]) => {
    const present = Object.hasOwn(observed, name) && observed[name] !== undefined;
    return {
      name,
      expected,
      observed: present ? observed[name] : null,
      passed: present && isDeepStrictEqual(observed[name], expected),
      missing: !present,
    };
  });
  if (!checks.length) throw Error(`${fixture.id} has no acceptance checks`);
  const failures = checks.filter(check => !check.passed).map(check => ({
    kind: check.missing ? 'missing-evidence' : 'condition-mismatch',
    check: check.name,
  }));
  if (executionFailure) failures.unshift(executionFailure);
  return {passed: failures.length === 0, checks, failures};
}

export function summarize(fixtures, attempts, repetitions) {
  return fixtures.map(({id, category}) => {
    const observed = attempts.filter(attempt => attempt.id === id);
    const byRepeat = new Map(observed.map(attempt => [attempt.repetition, attempt]));
    if (byRepeat.size !== observed.length || [...byRepeat.keys()].some(
      repeat => !Number.isInteger(repeat) || repeat < 1 || repeat > repetitions
    )) throw Error(`Invalid repetition records for ${id}`);
    const executed = observed.filter(attempt => attempt.executed);
    return {
      id,
      category,
      planned: repetitions,
      attempted: observed.length,
      executed: executed.length,
      passed: executed.filter(attempt => attempt.passed).length,
      failed: executed.filter(attempt => !attempt.passed).length,
      firstPassSuccess: byRepeat.get(1)?.executed ? byRepeat.get(1).passed : unknown,
      corrections: executed.length ? executed.reduce((sum, attempt) => sum + attempt.corrections, 0) : unknown,
    };
  });
}
