import test from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// Design examples only. All inputs are made-up normalized receipts from trusted
// boundaries. This file has no connector, persistence, launcher or turn submission.
const binding = {
  project: 'p1', canonicalRoot: '/example/p1', projectRevision: 'limit-3',
  request: 'r1', grantRevision: 'consent-2', thread: 'thread1', runtime: 'cli-A'
};
const request = {...binding, hostedSearch: 'live'};
const project = {id: 'p1', canonicalRoot: '/example/p1', revision: 'limit-3',
  modes: ['disabled', 'live'], requiredSearchLimits: [], initiative: 'semi'};
const grant = {...binding, hostedSearch: 'live', active: true, expiresAt: 200};
const admin = {resolved: true, modes: ['disabled', 'live'], readOnly: true, never: true};
const expected = {
  hostedSearch: 'live', readScope: 'project-file-tools', sandbox: 'readOnly', writes: false,
  shell: false, shellNetwork: false, approvalPolicy: 'never',
  initiative: 'semi', goalCompletion: 'owner-review', desktopRelay: false
};
const proof = {binding, access: expected, attempt: 'attempt-1'};

function assess({r = request, p = project, g = grant, a = admin, evidence = proof,
  now = 100, attempt = 'attempt-1'} = {}) {
  if (Object.keys(r).some(key => key !== 'hostedSearch' && !Object.hasOwn(binding, key))) return 'denied';
  if (Object.keys(binding).some(key => typeof r[key] !== 'string' || !r[key])) return 'denied';
  if (!['disabled', 'live'].includes(r.hostedSearch)) return 'unsupported';
  if (p.id !== r.project || p.canonicalRoot !== r.canonicalRoot || p.revision !== r.projectRevision ||
      !p.modes.includes(r.hostedSearch)) return 'denied';
  if (g.active !== true || !Number.isFinite(g.expiresAt) || g.expiresAt <= now || g.hostedSearch !== r.hostedSearch ||
      Object.keys(binding).some(key => r[key] !== g[key])) return 'denied';
  if (a.resolved !== true || !Array.isArray(a.modes) ||
      typeof a.readOnly !== 'boolean' || typeof a.never !== 'boolean') return 'unsupported';
  if (!a.modes.includes(r.hostedSearch) || !a.readOnly || !a.never) return 'denied';
  if (p.requiredSearchLimits.length) return 'unsupported'; // No validated enforcing adapter in v1.
  if (!evidence?.attempt) return 'unsupported';
  if (evidence.attempt !== attempt) return 'mismatch';
  if (Object.keys(binding).some(key => r[key] !== evidence.binding?.[key])) return 'mismatch';
  const access = {...expected, hostedSearch: r.hostedSearch, initiative: p.initiative};
  return isDeepStrictEqual(access, evidence.access) ? 'verified-fixture' : 'mismatch';
}

test('proposed preview: exact synthetic receipt preserves every independent dimension', () => {
  assert.equal(assess(), 'verified-fixture');
  for (const mode of ['disabled', 'live']) {
    const r = {...request, hostedSearch: mode};
    const g = {...grant, hostedSearch: mode};
    assert.equal(assess({r, g, evidence: {...proof, access: {...expected, hostedSearch: mode}}}), 'verified-fixture');
  }
  for (const change of [
    {hostedSearch: 'disabled'}, {readScope: 'host'}, {sandbox: 'workspaceWrite'},
    {writes: true}, {shell: true}, {shellNetwork: true}, {approvalPolicy: 'on-request'},
    {initiative: 'auto'}, {goalCompletion: 'automatic'}, {desktopRelay: true}
  ]) assert.equal(assess({evidence: {...proof, access: {...expected, ...change}}}), 'mismatch');
});

test('project and administrator denials, unknown runtime, quota and domain requirements have no fallback', () => {
  assert.equal(assess({p: {...project, modes: ['disabled']}}), 'denied');
  for (const change of [{modes: []}, {modes: ['disabled', 'cached']}, {readOnly: false}, {never: false}])
    assert.equal(assess({a: {...admin, ...change}}), 'denied');
  for (const mode of ['cached', 'indexed', 'anything'])
    assert.equal(assess({r: {...request, hostedSearch: mode}}), 'unsupported');
  assert.equal(assess({a: {...admin, resolved: false}}), 'unsupported');
  assert.equal(assess({a: {resolved: true}}), 'unsupported');
  for (const extra of [{runtimeId: 'host'}, {writes: true}, {share: true}, {autonomy: 'auto'}])
    assert.equal(assess({r: {...request, ...extra}}), 'denied');
  for (const limit of ['domain-allowlist', 'query-quota'])
    assert.equal(assess({p: {...project, requiredSearchLimits: [limit]}}), 'unsupported');
  assert.equal(assess({evidence: null}), 'unsupported');
  assert.equal(assess({evidence: {...proof, attempt: null}}), 'unsupported');
});

test('restart and resume recheck live bindings, revocation, expiry and proof identity', () => {
  assert.equal(assess({g: {...grant, active: false}}), 'denied');
  assert.equal(assess({now: grant.expiresAt}), 'denied');
  assert.equal(assess({attempt: 'after-restart'}), 'mismatch');
  assert.equal(assess({attempt: 'after-restart', evidence: {...proof, attempt: 'after-restart'}}), 'verified-fixture');
  assert.equal(assess({g: {...grant, grantRevision: 'reissued'}}), 'denied');
  assert.equal(assess({p: {...project, canonicalRoot: '/moved'}}), 'denied');
  assert.equal(assess({p: {...project, revision: 'changed'}}), 'denied');
  for (const key of ['project', 'canonicalRoot', 'projectRevision', 'request', 'grantRevision', 'thread', 'runtime']) {
    assert.equal(assess({r: {...request, [key]: 'other'}}), 'denied');
    assert.equal(assess({evidence: {...proof, binding: {...binding, [key]: 'other'}}}), 'mismatch');
  }
});
