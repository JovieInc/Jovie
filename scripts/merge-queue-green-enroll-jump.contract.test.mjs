import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fixture,
  mainSha,
  sha,
} from './lib/__tests__/helpers/green-enroll-fixture.mjs';

// Jump budget ledger (formal model scripts/formal/models/queue-jump-budget.tla.ts).
const JUMP_EVENT = 'jovie-compounding-jump-event/v2';
const compoundingLabels = {
  pageInfo: { hasNextPage: false },
  nodes: [{ name: 'compounding' }],
};
const jumpEvent = (id, pr, minutesAgo, kind = 'capped') => ({
  id,
  context: JUMP_EVENT,
  state: 'success',
  description: `jump #${pr} ${kind}`,
  created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});
const olderMainSha = 'c'.repeat(40);

test('a merge to main does not reset the hourly jump budget', async () => {
  const result = await fixture({
    overrides: { 1: { labels: compoundingLabels } },
    queueEntries: [],
    statusesByRef: {
      [olderMainSha]: [jumpEvent(2, 41, 10), jumpEvent(1, 40, 20)],
    },
    mainCommitsInWindow: [{ sha: mainSha }, { sha: olderMainSha }],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.ok(!result.statusWrites.some(write => write.context === JUMP_EVENT));
});

test('a jump is charged before the enqueue, so a crash cannot leave it free', async () => {
  const mutationsAtCharge = [];
  const effects = {};
  const result = await fixture({
    overrides: { 1: { labels: compoundingLabels } },
    queueEntries: [],
    mutationError: new Error('runner lost after enqueue'),
    effectSink: effects,
    afterStatusWrite: receipt => {
      if (receipt.context === JUMP_EVENT) {
        mutationsAtCharge.push(effects.mutations.length);
      }
    },
  });
  assert.deepEqual(mutationsAtCharge, [0]);
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha, jump: true }]);
  const charge = result.statusWrites.find(
    write => write.context === JUMP_EVENT
  );
  assert.equal(charge.sha, mainSha);
  assert.equal(charge.description, 'jump #1 capped');
});

test('a concurrent run that charged first takes the last jump; this one tail-admits', async () => {
  const result = await fixture({
    overrides: { 1: { labels: compoundingLabels } },
    queueEntries: [],
    statusesByRef: { [mainSha]: [jumpEvent(1, 40, 5)] },
    afterStatusWrite: (receipt, ledger) => {
      if (receipt.context !== JUMP_EVENT) return;
      // Another enroll run appended its charge between our read and our append.
      ledger.store(mainSha, jumpEvent(10_000, 99, 0));
    },
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('a ledger that cannot see the whole hour grants no capped jump', async () => {
  const result = await fixture({
    overrides: { 1: { labels: compoundingLabels } },
    queueEntries: [],
    ledgerTruncated: true,
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('a security jump goes ahead with the cap full and is charged as exempt', async () => {
  const result = await fixture({
    overrides: {
      1: {
        labels: {
          pageInfo: { hasNextPage: false },
          nodes: [
            { name: 'security-fast-track' },
            { name: 'security-severity:high' },
          ],
        },
      },
    },
    queueEntries: [],
    statusesByRef: { [mainSha]: [jumpEvent(2, 41, 5), jumpEvent(1, 40, 10)] },
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha, jump: true }]);
  assert.equal(
    result.statusWrites.find(write => write.context === JUMP_EVENT)
      ?.description,
    'jump #1 exempt'
  );
});
