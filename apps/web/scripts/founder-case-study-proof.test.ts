import { describe, expect, it } from 'vitest';
import {
  DOGFOOD_RECEIPT_NO_RETENTION,
  JOVIE_DOGFOOD_RECEIPT_SCHEMA,
} from '@/lib/agent-os/dogfood-receipt';
import { summarizeFounderCaseStudyProof } from './founder-case-study-proof';

function receipt(subjectId: string) {
  return {
    schema: JOVIE_DOGFOOD_RECEIPT_SCHEMA,
    subjectId,
    product: 'jov',
    kind: 'agent_on_behalf',
    driver: 'mcp',
    missionId: 'profile-update',
    actor: 'private actor',
    environment: 'production',
    deploymentId: 'deployment',
    commitSha: 'a'.repeat(40),
    flagCohort: 'production',
    startedAt: '2026-12-08T00:00:00Z',
    completedAt: '2026-12-08T00:00:01Z',
    outcome: 'passed',
    blocker: null,
    invocation: null,
    evidenceRefs: ['private artifact'],
    privacy: DOGFOOD_RECEIPT_NO_RETENTION,
    missionObservation: {
      purpose: 'capability',
      method: 'goal_driven',
      missionRevision: 1,
      goalCompletion: 'completed',
      correctness: 'correct',
      resultingState: 'private resulting state',
      checks: [
        {
          criterion: 'Profile updated',
          status: 'passed',
          evidenceRefs: ['private artifact'],
        },
      ],
      friction: { assessment: 'acceptable', details: [] },
      recovery: { retries: 0, details: [] },
      durationMs: 1000,
      resources: { status: 'not_applicable', reason: 'No billable calls' },
    },
  };
}

describe('founder case study proof', () => {
  const ids = ['private-tim-id', 'private-jovie-id'] as const;
  const tim = receipt(ids[0]);
  const jovie = receipt(ids[1]);

  it('returns only the account labels and verified check counts', () => {
    expect(summarizeFounderCaseStudyProof([tim, jovie], ids)).toEqual([
      { account: 'Tim', checkedOutcomes: 1 },
      { account: 'Jovie', checkedOutcomes: 1 },
    ]);
  });

  it.each([
    ['missing account', [tim, null]],
    ['wrong account', [tim, tim]],
    ['different deployment', [tim, { ...jovie, deploymentId: 'other' }]],
    ['staging run', [tim, { ...jovie, environment: 'staging' }]],
    ['human run', [tim, { ...jovie, kind: 'founder_real_account' }]],
    ['unobserved outcome', [tim, { ...jovie, missionObservation: null }]],
    [
      'scripted run',
      [
        tim,
        {
          ...jovie,
          missionObservation: {
            ...jovie.missionObservation,
            method: 'scripted',
          },
        },
      ],
    ],
  ])('rejects %s', (_label, receipts) => {
    expect(() =>
      summarizeFounderCaseStudyProof([receipts[0], receipts[1]], ids)
    ).toThrow();
  });
});
