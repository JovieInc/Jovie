// ci-lane: script-contract-vitest group=main-release-readiness-pages
import { describe, expect, it } from 'vitest';
import {
  BUDGET_MINUTES,
  GOAL_MINUTES,
  measure,
  stagedAt,
} from '../staging-lead-time.mjs';

const SHA = 'b'.repeat(40);
const MERGED = '2026-11-29T04:38:55Z';
const at = minutes =>
  new Date(Date.parse(MERGED) + minutes * 60_000).toISOString();
const aliasJob = (completedAt, conclusion = 'success') => ({
  name: 'staging-release / Alias verified preview to staging.jov.ie',
  steps: [
    { name: 'Recheck main immediately before staging alias', conclusion },
    {
      name: 'Alias verified deployment',
      conclusion,
      completed_at: completedAt,
    },
  ],
});
const run = (minutes, extra = {}) =>
  measure({
    sha: SHA,
    outcome: 'deployed',
    mergedAt: MERGED,
    jobs: [
      { name: 'staging-release / Canary Health Gate' },
      aliasJob(at(minutes)),
    ],
    ...extra,
  });

describe('staging lead time', () => {
  it('keeps the goal at 10 minutes and the alarm above it', () => {
    expect(GOAL_MINUTES).toBe(10);
    expect(BUDGET_MINUTES > GOAL_MINUTES).toBe(true);
  });

  it('reads the alias step, not the alias job end', () => {
    expect(stagedAt([aliasJob(at(19))])).toBe(at(19));
    expect(stagedAt([aliasJob(at(19), 'skipped')])).toBe(null);
    expect(stagedAt([{ name: 'Canary Health Gate (staging)' }])).toBe(null);
  });

  it('passes inside the goal and inside the budget', () => {
    expect(run(8.25)).toMatchObject({
      minutes: 8.3,
      verdict: 'within-goal',
      conclusion: 'success',
    });
    expect(run(43.04)).toMatchObject({
      minutes: 43,
      verdict: 'within-budget',
      conclusion: 'success',
    });
  });

  it('fails over the budget so a repair issue opens', () => {
    expect(run(58)).toMatchObject({
      verdict: 'over-budget',
      conclusion: 'failure',
    });
  });

  it('fails when a deployed generation cannot be timed', () => {
    expect(run(10, { jobs: [] })).toMatchObject({
      verdict: 'unmeasured',
      conclusion: 'failure',
    });
    expect(run(10, { mergedAt: '' })).toMatchObject({ verdict: 'unmeasured' });
    expect(run(-1)).toMatchObject({ verdict: 'unmeasured' });
  });

  it('says nothing about a generation that did not stage', () => {
    for (const outcome of ['superseded', 'not_applicable', '']) {
      const args = { sha: SHA, outcome, mergedAt: MERGED, jobs: [] };
      expect(measure(args)).toMatchObject({
        verdict: 'not-staged',
        conclusion: 'skip',
      });
    }
  });
});
