import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  LAG_FINGERPRINT,
  planReports,
  remediationFingerprint,
  updateBlockerState,
} from './production-drift-dedupe.mjs';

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

const blocked = 'a'.repeat(40);
const later = 'b'.repeat(40);
const authGate = {
  ...receipt('staging-gate'),
  gate: 'staging-release / Canary Health Gate (staging) / Canary health gate / tests/e2e/auth-overlay-clearance.spec.ts',
  evidence: { runId: 7, generation: blocked, detail: 'expected 28, got 32' },
};
const observe = (previous, observation) =>
  planReports({
    previous,
    updated: updateBlockerState(previous, observation),
    observation,
  });
const stale = {
  plan: { state: 'production-stale', alert: true },
  metrics: [
    {
      against: 'main',
      production_lag_commits: 9,
      production_lag_minutes: 184.4,
    },
  ],
  openGenerations: [blocked, later],
};

test('the first failure of a release gate reaches the repair queue once', () => {
  const first = observe(state({}), {
    ...stale,
    blocker: authGate,
    firstBadPr: 'https://github.com/JovieInc/Jovie/pull/1',
  });
  assert.equal(first.reports.length, 1);
  const [report] = first.reports;
  assert.equal(report.conclusion, 'failure');
  assert.equal(
    report.fingerprint,
    'release-blocked-auth-overlay-clearance-012345'
  );
  assert.match(report.detail, /9 merges behind main, the oldest 184 minutes/);
  assert.match(report.detail, /pull\/1/);
  assert.match(report.runUrl, /actions\/runs\/7$/);

  // The same check failing the next release adds no second report.
  const again = observe(first.state, { ...stale, blocker: authGate });
  assert.deepEqual(again.reports, []);
});

test('a blocker recorded before reporting existed is still reported', () => {
  const { reports } = observe(
    state({ [authGate.fingerprint]: structuredClone(authGate) }),
    { ...stale, blocker: authGate }
  );
  assert.deepEqual(
    reports.map(report => report.conclusion),
    ['failure']
  );
});

test('the issue closes only once production has moved past the release', () => {
  const { state: open } = observe(state({}), { ...stale, blocker: authGate });
  const waiting = observe(open, {
    plan: { state: 'catching-up' },
    openGenerations: [blocked],
  });
  assert.deepEqual(waiting.reports, []);
  const unreadable = observe(open, { plan: { state: 'unknown' } });
  assert.deepEqual(unreadable.reports, []);
  assert.ok(unreadable.state.blockers[authGate.fingerprint]);

  const passed = observe(open, {
    plan: { state: 'catching-up' },
    openGenerations: [later],
  });
  assert.deepEqual(
    passed.reports.map(report => [report.conclusion, report.fingerprint]),
    [['success', remediationFingerprint(authGate)]]
  );
  assert.deepEqual(passed.state.blockers, {});
});

test('lag with no failed release behind it raises its own alarm, once', () => {
  const first = observe(state({}), stale);
  assert.deepEqual(
    first.reports.map(report => [report.conclusion, report.fingerprint]),
    [['failure', LAG_FINGERPRINT]]
  );
  assert.deepEqual(observe(first.state, stale).reports, []);
  const caughtUp = observe(first.state, {
    plan: { state: 'current' },
    openGenerations: [later],
  });
  assert.deepEqual(
    caughtUp.reports.map(report => report.conclusion),
    ['success']
  );
  assert.equal(caughtUp.state.lagReported, undefined);
});

test('checks that hold a release read control sizes from their owner', () => {
  const gate = readFileSync(
    new URL('../workflows/canary-health-gate.yml', import.meta.url),
    'utf8'
  );
  const specs = [
    ...new Set(
      [...gate.matchAll(/tests\/e2e\/[\w./-]+\.spec\.ts/g)].map(m => m[0])
    ),
  ];
  assert.ok(specs.length > 0);
  for (const spec of specs) {
    const source = readFileSync(
      new URL(`../../apps/web/${spec}`, import.meta.url),
      'utf8'
    );
    assert.doesNotMatch(
      source,
      /(?:height|width)\)\.toBe\(\d/,
      `${spec} hard-codes a control size; import it from the design system`
    );
  }
});
