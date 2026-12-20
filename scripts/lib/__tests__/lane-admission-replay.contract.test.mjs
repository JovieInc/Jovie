import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import { normalizePr } from '../lane-admission.mjs';
import {
  groupCasualties,
  parseGroupRuns,
  replayAdmission,
} from '../lane-admission-replay.mjs';
import {
  at,
  HOUR,
  landed,
  NOW,
  prNode,
} from './fixtures/lane-admission-nodes.mjs';

const sha = c => c.repeat(40);
const run = (id, pr, base, head, conclusion, hoursAgo) => ({
  id,
  head_branch: `gh-readonly-queue/main/pr-${pr}-${sha(base)}`,
  head_sha: sha(head),
  conclusion,
  created_at: at(hoursAgo),
  updated_at: at(hoursAgo - 0.25),
});

describe('merge-group runs', () => {
  test('parses the queue branch and drops non-queue runs', () => {
    const runs = parseGroupRuns([
      run(1, 10, 'a', 'b', 'failure', 2),
      { id: 2, head_branch: 'main', created_at: at(1) },
    ]);
    assert.deepEqual(
      runs.map(r => [r.pr, r.baseSha[0], r.headSha[0], r.outcome]),
      [[10, 'a', 'b', 'failure']]
    );
  });

  test("a run built on another PR's failed group is a casualty with that PR's lane", () => {
    const runs = parseGroupRuns([
      run(1, 10, 'a', 'b', 'failure', 3),
      run(2, 20, 'b', 'c', 'cancelled', 2.9),
      run(3, 20, 'a', 'd', 'success', 2),
    ]);
    const lanes = { 10: 'macos', 20: 'marketing' };
    const [c] = groupCasualties(runs, n => lanes[n]);
    assert.deepEqual(
      [c.pr, c.lane, c.culprit, c.culpritLane],
      [20, 'marketing', 10, 'macos']
    );
    assert.ok(Math.abs(c.delayMinutes - 0.9 * 60) < 1e-6);
  });
});

describe('replayAdmission', () => {
  test('the flat cap holds a marketing PR behind other lanes; lane admission does not', () => {
    const macos = Array.from({ length: 25 }, (_, i) =>
      prNode(100 + i, { lane: 'macos', createdAt: at(20) })
    );
    const marketing = prNode(7, { lane: 'marketing', createdAt: at(2) });
    const nodes = [...macos, marketing];
    const result = replayAdmission({
      prs: nodes.map(n => normalizePr(n, NOW)),
      subjects: new Map(),
      groupRuns: [],
      from: NOW - 3 * HOUR,
      to: NOW,
    });
    assert.equal(result.openAdmission.flatCapHolds, 1);
    assert.equal(result.openAdmission.flatCapCrossLaneHolds, 1);
    assert.equal(result.openAdmission.laneHolds, 0);
    assert.equal(result.openAdmission.laneCrossLaneHolds, 0);
  });

  test('exempt publications are not replayed', () => {
    const macos = Array.from({ length: 25 }, (_, i) =>
      prNode(100 + i, { lane: 'macos', createdAt: at(20) })
    );
    const nodes = [...macos, prNode(7, { lane: 'web', createdAt: at(2) })];
    const result = replayAdmission({
      prs: nodes.map(n => normalizePr(n, NOW)),
      subjects: new Map([[7, { labels: ['security-fast-track'] }]]),
      groupRuns: [],
      from: NOW - 3 * HOUR,
      to: NOW,
    });
    assert.equal(result.openAdmission.publications, 0);
  });

  test('counts merges and own pass rate in the window', () => {
    const result = replayAdmission({
      prs: [landed(1, 'web', 1), landed(2, 'ios', 30)].map(n =>
        normalizePr(n, NOW)
      ),
      subjects: new Map(),
      groupRuns: [],
      from: NOW - 24 * HOUR,
      to: NOW,
    });
    assert.equal(result.merges, 1);
    assert.equal(result.mergeGroupRuns.ownPassRate, 1);
  });
});
