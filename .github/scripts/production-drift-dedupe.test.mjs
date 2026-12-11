import assert from 'node:assert/strict';
import { test } from 'node:test';
import { updateBlockerState } from './production-drift-dedupe.mjs';

const receipt = (cause, detail = cause) => ({
  fingerprint: '0123456789abcdef',
  stage: 'staging-controller.yml',
  configGeneration: 'opaque-generation-7',
  gate: 'tests/release.spec.ts',
  cause,
  owner: 'release-owner',
  evidence: { detail },
});

const state = blockers => ({ version: 1, blockers });

test('retains the first exact receipt for repeated fingerprint and cause', () => {
  const first = receipt('staging-gate', 'first exact annotation');
  const initial = updateBlockerState(state({}), { blocker: first });
  assert.equal(initial.changed, true);
  const result = updateBlockerState(initial.state, {
    plan: { state: 'production-stale' },
    blocker: receipt('staging-gate', 'new annotation'),
  });
  assert.equal(result.changed, false);
  assert.equal(result.reason, 'same-cause-first-receipt-retained');
  assert.equal(
    result.state.blockers[first.fingerprint].evidence.detail,
    'first exact annotation'
  );
});

test('refreshes the existing fingerprint only when its cause changes', () => {
  const oldReceipt = receipt('staging-gate', 'old cause evidence');
  const newReceipt = receipt('build-failure', 'new cause evidence');
  const result = updateBlockerState(
    state({ [oldReceipt.fingerprint]: oldReceipt }),
    { plan: { state: 'production-stale' }, blocker: newReceipt }
  );
  assert.equal(result.changed, true);
  assert.equal(result.reason, 'cause-changed');
  assert.deepEqual(result.state.blockers[newReceipt.fingerprint], newReceipt);
});

test('retains prior state when observation evidence is unknown', () => {
  const prior = state({
    [receipt('staging-gate').fingerprint]: receipt('staging-gate'),
  });
  const result = updateBlockerState(prior, {
    plan: { state: 'unknown' },
    blocker: receipt('controller-failure'),
  });
  assert.equal(result.changed, false);
  assert.equal(result.reason, 'observation-unknown');
  assert.deepEqual(result.state, prior);
});

test('does not treat missing or malformed persisted state as an empty baseline', () => {
  assert.throws(
    () => updateBlockerState(undefined, { plan: { state: 'unknown' } }),
    /missing or malformed/
  );
});
