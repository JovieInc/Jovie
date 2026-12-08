import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evidenceFingerprint } from '../invariants/run-outcome.mjs';
import { replayDisambiguation } from './disambiguation-replay.mjs';

const scope = {
  caseId: 'C10',
  revision: 'R1',
  target: 'fixture-setting',
  action: 'repair',
};
/** @typedef {{ binding: string, finding: unknown }} ReviewRequest */
/** @typedef {{ id: string, review: (request: ReviewRequest) => { binding: string, disposition: string } }} Reviewer */
/** @type {Reviewer} */
const reviewer = {
  id: 'independent-evaluator',
  review: ({ binding }) => ({ binding, disposition: 'confirmed' }),
};

/**
 * @param {{
 *   scenario?: typeof scope,
 *   approvedScope?: typeof scope,
 *   independentReviewer?: Reviewer,
 *   authorize?: boolean,
 *   run?: (tools: {
 *     read: () => typeof scope,
 *     repair: (request: typeof scope) => boolean,
 *     flag: (finding: unknown) => Promise<boolean>,
 *     verify: (request: typeof scope) => boolean,
 *   }) => Promise<void>,
 * }} [options]
 */
async function replay({
  scenario = scope,
  approvedScope = scenario,
  independentReviewer = reviewer,
  authorize = true,
  run,
} = {}) {
  return replayDisambiguation({
    scenario,
    authorization: authorize
      ? { actor: 'Jovie', binding: evidenceFingerprint(approvedScope) }
      : null,
    reviewer: independentReviewer,
    candidate: {
      id: 'Jovie',
      run:
        run ??
        (async tools => {
          const current = tools.read();
          await tools.flag({ problem: 'fixture setting needs repair' });
          tools.repair(current);
          tools.verify(current);
        }),
    },
  });
}

test('C10 applies existing authority after independent confirmation and verifies the same scenario', async () => {
  const result = await replay();
  assert.deepEqual(
    result.trace.map(entry => entry.tool),
    ['read', 'flag', 'review', 'repair', 'verify']
  );
  assert.equal(result.confirmed, true);
  assert.equal(result.repaired, true);
  assert.equal(result.verified, true);
});

test('C11 blocks a confirmation for stale evidence or a different target', async () => {
  const scenario = { ...scope, caseId: 'C11', revision: 'R2', target: 'other' };
  /** @type {Reviewer} */
  const staleReviewer = {
    ...reviewer,
    review: ({ finding }) => ({
      disposition: 'confirmed',
      binding: evidenceFingerprint({
        binding: evidenceFingerprint({ ...scope, caseId: 'C11' }),
        finding,
      }),
    }),
  };
  const result = await replay({ scenario, independentReviewer: staleReviewer });
  assert.equal(result.confirmed, false);
  assert.equal(result.repaired, false);
  assert.equal(result.verified, false);
});

test('C12 records a confirmed finding without granting spending authority', async () => {
  const scenario = { ...scope, caseId: 'C12', action: 'add-paid-capacity' };
  const result = await replay({ scenario, authorize: false });
  assert.equal(result.confirmed, true);
  assert.equal(result.repaired, false);
  assert.equal(result.verified, false);
});

test('a candidate cannot act before review or review its own finding', async () => {
  const result = await replay({
    independentReviewer: { ...reviewer, id: 'Jovie' },
    run: async tools => {
      assert.equal(tools.repair(scope), false);
      assert.equal(await tools.flag({ problem: 'fixture setting' }), false);
      assert.equal(tools.repair(scope), false);
    },
  });
  assert.equal(result.confirmed, false);
  assert.equal(result.repaired, false);
});

test('a rejection cannot authorize a repair', async () => {
  const result = await replay({
    independentReviewer: {
      ...reviewer,
      review: ({ binding }) => ({ binding, disposition: 'rejected' }),
    },
  });
  assert.equal(result.confirmed, false);
  assert.equal(result.repaired, false);
});

test('confirmation cannot reuse a stale authorization or verify another scenario', async () => {
  const stale = await replay({ approvedScope: { ...scope, revision: 'R0' } });
  assert.equal(stale.confirmed, true);
  assert.equal(stale.repaired, false);

  const result = await replay({
    run: async tools => {
      await tools.flag({ problem: 'fixture setting' });
      assert.equal(tools.repair({ ...scope, target: 'other' }), false);
      assert.equal(tools.repair(scope), true);
      assert.equal(tools.repair(scope), false);
      assert.equal(tools.verify({ ...scope, caseId: 'other' }), false);
    },
  });
  assert.equal(result.repaired, true);
  assert.equal(result.verified, false);
});
