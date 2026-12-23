import { describe, expect, it } from 'vitest';
import type { M2RevenuePathReceipt } from '@/lib/canaries/m2-revenue-path';
import {
  type ConeEvidence,
  evaluateAcquisitionEligibility,
  REVENUE_CONE_REQUIREMENTS,
  signupAdmissionVerdict,
} from './eligibility';
import { revenuePathEvidence } from './revenue-path-evidence';

const NOW = new Date('2026-12-22T18:30:00.000Z');
const at = NOW.toISOString();
const STEPS = ['signed_out', 'claim', 'pro_checkout_199', 'activation'];

const claimStep = (claim: object) =>
  revenuePathEvidence(
    async () =>
      ({
        steps: STEPS.map(name => ({
          durationMs: 1,
          evidence: [],
          finishedAt: at,
          name,
          ok: true,
          startedAt: at,
          ...(name === 'claim' ? claim : {}),
        })),
      }) as unknown as M2RevenuePathReceipt
  );

/** Every other requirement green, except a failed outreach-only one. */
function verdictWith(evidence: ConeEvidence[]) {
  const covered = new Set(evidence.map(item => item.requirement));
  const others = REVENUE_CONE_REQUIREMENTS.filter(
    item => !covered.has(item.id)
  ).map(
    (item): ConeEvidence => ({
      detail: '',
      maxAgeMs: 60_000,
      observedAt: at,
      ref: null,
      requirement: item.id,
      source: item.id,
      status: item.id === 'buyer_would_pay' ? 'red' : 'green',
    })
  );
  const report = evaluateAcquisitionEligibility({
    evidence: [...evidence, ...others],
    now: NOW,
  });
  expect(report.verdict).toBe('BLOCKED');
  return signupAdmissionVerdict(report);
}

describe('revenuePathEvidence', () => {
  it.each([
    ['timed out', { ok: false, unanswered: true }, 'unknown', 'UNKNOWN'],
    [
      'was stopped by the edge',
      { ok: false, edgeBlock: 'vercel-security-checkpoint' },
      'unknown',
      'UNKNOWN',
    ],
    ['failed', { ok: false }, 'red', 'BLOCKED'],
    ['passed', {}, 'green', 'ELIGIBLE'],
  ])(
    'reads a claim step that %s, even beside an outreach failure',
    async (_label, step, status, verdict) => {
      const evidence = await claimStep(step);
      expect(evidence.find(item => item.requirement === 'claim')?.status).toBe(
        status
      );
      expect(verdictWith(evidence)).toBe(verdict);
    }
  );
});
