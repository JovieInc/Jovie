import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readCached: vi.fn(),
  learnings: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/acquisition/eligibility.server', () => ({
  readCachedAcquisitionEligibility: mocks.readCached,
}));
vi.mock('@/lib/waitlist/cohort-learnings', () => ({
  countOpenCohortLearnings: mocks.learnings,
  MAX_OPEN_COHORT_LEARNINGS: 10,
}));

import {
  type ConeEvidence,
  evaluateAcquisitionEligibility,
  OUTREACH_ONLY_REQUIREMENT_IDS,
  REVENUE_CONE_REQUIREMENTS,
} from '@/lib/acquisition/eligibility';
import {
  holdStaleGoldenPathAdmission,
  readFreshAdmissionEvidenceHold,
} from '@/lib/waitlist/admission-evidence.server';

describe('readFreshAdmissionEvidenceHold', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readCached.mockResolvedValue({
      eligible: true,
      verdict: 'ELIGIBLE',
    });
    mocks.learnings.mockResolvedValue(0);
  });

  it('passes only when eligibility is green and learnings are under the cap', async () => {
    expect(await readFreshAdmissionEvidenceHold()).toBeNull();
    expect(mocks.learnings).toHaveBeenCalledTimes(1);
  });

  it.each([
    null,
    { eligible: false, verdict: 'BLOCKED' },
    { eligible: false, verdict: 'ELIGIBLE' },
    { eligible: true, verdict: 'UNKNOWN' },
  ])('holds on readiness %j without reading learnings', async report => {
    mocks.readCached.mockResolvedValue(report);
    expect(await readFreshAdmissionEvidenceHold()).toBe(
      'golden_path_not_green'
    );
    expect(mocks.learnings).not.toHaveBeenCalled();
  });

  it('holds when the readiness read throws', async () => {
    mocks.readCached.mockRejectedValue(new Error('redis down'));
    expect(await readFreshAdmissionEvidenceHold()).toBe(
      'golden_path_not_green'
    );
    expect(mocks.learnings).not.toHaveBeenCalled();
  });

  it('holds when cohort learnings are unreadable or at the cap', async () => {
    mocks.learnings.mockResolvedValue(null);
    expect(await readFreshAdmissionEvidenceHold()).toBe(
      'learnings_unavailable'
    );
    mocks.learnings.mockResolvedValue(10);
    expect(await readFreshAdmissionEvidenceHold()).toBe('open_learnings');
  });

  it('reads learnings again on the next admission attempt', async () => {
    await readFreshAdmissionEvidenceHold();
    await readFreshAdmissionEvidenceHold();
    expect(mocks.learnings).toHaveBeenCalledTimes(2);
  });

  describe('new signups vs the waitlist drain (Tim, 2026-12-22)', () => {
    const now = new Date();
    const outreachOnly = new Set<string>(OUTREACH_ONLY_REQUIREMENT_IDS);
    const evidence = (status: ConeEvidence['status'] = 'green') =>
      REVENUE_CONE_REQUIREMENTS.filter(item => !outreachOnly.has(item.id)).map(
        (item, index): ConeEvidence => ({
          detail: 'ok',
          maxAgeMs: 24 * 60 * 60_000,
          observedAt: new Date(now.getTime() - 60_000).toISOString(),
          ref: null,
          requirement: item.id,
          source: `test:${item.id}`,
          status: index === 0 ? status : 'green',
        })
      );

    it('lets a new signup through on the signup checks alone', async () => {
      mocks.readCached.mockResolvedValue(
        evaluateAcquisitionEligibility({ evidence: evidence(), now })
      );
      expect(await readFreshAdmissionEvidenceHold('new_signup')).toBeNull();
      expect(
        await holdStaleGoldenPathAdmission({
          admit: true,
          reason: 'admit_resolved_artist',
        })
      ).toEqual({ admit: true, reason: 'admit_resolved_artist' });
    });

    it('keeps the waitlist drain on all 15, so nobody already waiting is drained', async () => {
      mocks.readCached.mockResolvedValue(
        evaluateAcquisitionEligibility({ evidence: evidence(), now })
      );
      expect(await readFreshAdmissionEvidenceHold()).toBe(
        'golden_path_not_green'
      );
      expect(await readFreshAdmissionEvidenceHold('all_receipts')).toBe(
        'golden_path_not_green'
      );
    });

    it('downgrades a new signup when a signup check fails', async () => {
      mocks.readCached.mockResolvedValue(
        evaluateAcquisitionEligibility({ evidence: evidence('red'), now })
      );
      expect(
        await holdStaleGoldenPathAdmission({
          admit: true,
          reason: 'admit_resolved_artist',
        })
      ).toEqual({ admit: false, reason: 'hold_golden_path_not_green' });
    });
  });
});
