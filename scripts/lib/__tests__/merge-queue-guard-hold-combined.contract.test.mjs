import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { it } from 'node:test';
import {
  COMBINED_SIZE_STEP,
  COMBINED_SIZE_TITLE,
  GUARD_VERDICT_STEPS,
  guardEjectionHold,
} from '../merge-queue-guard-hold.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const HEAD = 'a'.repeat(40);
const BASE = 'c'.repeat(40);
const EXIT = { title: '', message: 'Process completed with exit code 1.' };
const OVER_BUDGET = {
  title: COMBINED_SIZE_TITLE,
  message: 'merged tree: a.mjs: 515 lines, over 500 and not baselined',
};

function decide({
  compare = 'ahead',
  annotations = [OVER_BUDGET, EXIT],
  aheadConclusion = 'success',
} = {}) {
  const run = {
    id: 1,
    run_attempt: 1,
    path: '.github/workflows/company-guards.yml',
    event: 'merge_group',
    status: 'completed',
    conclusion: 'failure',
    head_branch: `gh-readonly-queue/main/pr-7-${BASE}`,
    created_at: '2026-12-24T18:37:19Z',
  };
  return guardEjectionHold(
    {
      repository: 'JovieInc/Jovie',
      prNumber: 7,
      headSha: HEAD,
      since: '2026-12-24T18:14:56Z',
      removedAt: '2026-12-24T18:51:22Z',
      statuses: [],
      persist: false,
    },
    {
      listGuardRuns: async ({ head_sha }) =>
        head_sha ? [{ ...run, conclusion: aheadConclusion }] : [run],
      listJobs: async () => [
        {
          id: 5,
          name: 'Company guards',
          conclusion: 'failure',
          steps: [{ name: COMBINED_SIZE_STEP, conclusion: 'failure' }],
        },
      ],
      listAnnotations: async () => annotations,
      compareBase: async () => compare,
    }
  );
}

// #29721 failed this step at 18:37Z and again at 19:07Z on one head, and the
// second ejection rebuilt the groups behind it.
it('holds a head whose combined tree is over budget on main', async () => {
  for (const compare of ['ahead', 'identical']) {
    const held = await decide({ compare });
    assert.equal(held.action, 'block', compare);
    assert.equal(held.step, COMBINED_SIZE_STEP);
  }
});

it('re-enrolls when the overflow may belong to a PR ahead', async () => {
  for (const compare of ['diverged', 'behind']) {
    assert.deepEqual(await decide({ compare }), {
      action: 'allow',
      reason: 'guard-combined-base-not-on-main',
    });
  }
});

it('re-enrolls when the step crashed without naming a file', async () => {
  assert.deepEqual(await decide({ annotations: [EXIT] }), {
    action: 'allow',
    reason: 'guard-combined-size-unproven',
  });
});

it('classifies every Company Guards step as a verdict or as setup', () => {
  const setup = [
    'Check out exact combined tree and protected size base',
    'Read pin',
    'Fetch pinned guard suite',
    'Verify pinned output-quality canon against the candidate tree',
    'Materialize guard baselines',
    'Fetch diff base for size-500',
    'Resolve protected base for combined queue tree',
    'Pin drift',
  ];
  const { steps } = load(
    readFileSync(
      resolve(
        import.meta.dirname,
        '../../../.github/workflows/company-guards.yml'
      ),
      'utf8'
    )
  ).jobs['company-guards'];
  const names = steps.filter(step => step.name).map(step => step.name);
  assert.deepEqual(names.sort(), [...setup, ...GUARD_VERDICT_STEPS].sort());
});
