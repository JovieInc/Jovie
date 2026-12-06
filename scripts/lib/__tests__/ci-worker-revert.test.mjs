import { describe, expect, it } from 'vitest';

import { planCiWorkerRevert } from '../ci-worker-revert.mjs';
import { LEDGER_SCHEMA, recordRun } from '../flake-ledger.mjs';

const NOW = Date.parse('2026-12-06T12:00:00Z');
const BLOG = 'ci-blog-content';
const STORYBOOK = 'ci-storybook-surfaces';
const PYTEST = 'ci-fast-structural-python';
const BLOG_JOB = 'job:Blog Content Qualification';
const STORYBOOK_JOB = 'job:Storybook Surface Matrix (combined) (1)';
const PYTEST_JOB = 'job:ci-fast (structural python)';
const IDS = Array.from({ length: 50 }, (_, index) => index + 1);

function observation(runId, overrides = {}) {
  return {
    workflowPath: '.github/workflows/ci.yml',
    runId,
    runAttempt: 1,
    headSha: 'a'.repeat(40),
    baseSha: 'b'.repeat(40),
    conclusion: 'success',
    observedAt: new Date(NOW - 1000).toISOString(),
    ...overrides,
  };
}

function ledgerWithFlips(ids, subjects, rerunOverrides = {}) {
  let ledger = {
    schemaVersion: LEDGER_SCHEMA,
    failures: [],
    flips: [],
    retries: [],
  };
  for (const id of IDS) {
    if (ids.includes(id)) {
      ledger = recordRun(
        ledger,
        observation(id, {
          conclusion: 'failure',
          failedSubjects: subjects,
        }),
        { now: NOW }
      ).ledger;
      ledger = recordRun(
        ledger,
        observation(id, {
          runAttempt: 2,
          ...rerunOverrides,
        }),
        { now: NOW }
      ).ledger;
    } else {
      ledger = recordRun(ledger, observation(id), { now: NOW }).ledger;
    }
  }
  return ledger;
}

describe('worker-count rollback plan', () => {
  it('proposes two workers for each affected lane with verified flips above 2%', () => {
    const ledger = ledgerWithFlips(
      [1, 2],
      [
        BLOG_JOB,
        STORYBOOK_JOB,
        'job:Storybook Surface Matrix (combined) (2)',
        PYTEST_JOB,
      ]
    );

    const plan = planCiWorkerRevert(
      ledger,
      {
        [BLOG]: [...IDS, 1],
        [STORYBOOK]: IDS,
        [PYTEST]: IDS,
      },
      { now: NOW }
    );

    expect(plan.map(row => row.lane)).toEqual([PYTEST, STORYBOOK, BLOG]);
    for (const row of plan) {
      expect(row).toMatchObject({
        workers: 2,
        n: 50,
        verifiedFlips: 2,
        rate: 0.04,
      });
      expect(row.ci95).toBeTruthy();
    }
  });

  it('leaves an exact 2% rate and unknown cohorts alone', () => {
    const ledger = ledgerWithFlips([1], [BLOG_JOB]);
    expect(planCiWorkerRevert(ledger, { [BLOG]: IDS }, { now: NOW })).toEqual(
      []
    );
    expect(planCiWorkerRevert(ledger, {}, { now: NOW })).toEqual([]);
    expect(
      planCiWorkerRevert(ledger, { [BLOG]: [1, 999] }, { now: NOW })
    ).toEqual([]);
    expect(planCiWorkerRevert(null, { [BLOG]: IDS }, { now: NOW })).toEqual([]);
  });

  it('does not plan a rollback from expired observations', () => {
    const ledger = ledgerWithFlips([1, 2], [BLOG_JOB]);
    expect(
      planCiWorkerRevert(
        ledger,
        { [BLOG]: IDS },
        {
          now: NOW + 8 * 24 * 60 * 60 * 1000,
        }
      )
    ).toEqual([]);
  });

  it('excludes evidence gates, certification, and unrelated jobs', () => {
    const cohorts = { [BLOG]: IDS, [STORYBOOK]: IDS, [PYTEST]: IDS };
    for (const subjects of [
      ['job:PR Ready'],
      [
        'job:Storybook Surface Matrix (combined) (certification)',
        'job:Other tests',
      ],
      [],
    ]) {
      expect(
        planCiWorkerRevert(ledgerWithFlips([1, 2], subjects), cohorts, {
          now: NOW,
        })
      ).toEqual([]);
    }
  });

  it('excludes bulk reruns and reruns on a different base', () => {
    const cohorts = { [BLOG]: IDS };
    expect(
      planCiWorkerRevert(
        ledgerWithFlips([1, 2, 3, 4, 5], [BLOG_JOB], { actor: 'maintainer' }),
        cohorts,
        { now: NOW }
      )
    ).toEqual([]);
    expect(
      planCiWorkerRevert(
        ledgerWithFlips([1, 2], [BLOG_JOB], { baseSha: 'c'.repeat(40) }),
        cohorts,
        { now: NOW }
      )
    ).toEqual([]);
  });
});
