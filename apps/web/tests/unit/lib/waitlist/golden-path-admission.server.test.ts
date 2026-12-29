import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readCached: vi.fn(),
  settings: vi.fn(),
  learnings: vi.fn(),
  bugReports: vi.fn(),
}));

vi.mock('@/lib/observability/build-info', () => ({
  resolveCommitSha: () => 'a'.repeat(40),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/acquisition/eligibility.server', () => ({
  readCachedAcquisitionEligibility: mocks.readCached,
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: mocks.bugReports }) }),
  },
}));
vi.mock('@/lib/waitlist/settings', () => ({
  getWaitlistSettings: mocks.settings,
}));
vi.mock('@/lib/waitlist/cohort-learnings', () => ({
  countOpenCohortLearnings: mocks.learnings,
  MAX_OPEN_COHORT_LEARNINGS: 3,
}));

import {
  type ConeEvidence,
  evaluateAcquisitionEligibility,
  OUTREACH_ONLY_REQUIREMENT_IDS,
  REVENUE_CONE_REQUIREMENTS,
  SIGNUP_ADMISSION_REQUIREMENT_IDS,
} from '@/lib/acquisition/eligibility';
import { assertStagingDatabaseIsolation } from '@/lib/startup/db-host-guard';
import {
  holdStaleGoldenPathAdmission,
  readFreshAdmissionEvidenceHold,
} from '@/lib/waitlist/admission-evidence.server';
import {
  decideGoldenPathAdmissionForArtist,
  readGoldenPathTurnContext,
  resetGoldenPathAdmissionCaches,
} from '@/lib/waitlist/golden-path-admission.server';

const artist = { spotifyArtistId: '4Uwpa6zW3zzCSQvooQNksm', reach: 3_200 };
const green = { eligible: true, verdict: 'ELIGIBLE' };
const roomy = {
  autoAcceptEnabled: true,
  autoAcceptDailyLimit: 10,
  autoAcceptedToday: 2,
};

describe('golden-path admission server reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetGoldenPathAdmissionCaches();
    mocks.readCached.mockResolvedValue(green);
    mocks.settings.mockResolvedValue(roomy);
    mocks.learnings.mockResolvedValue(0);
    mocks.bugReports.mockResolvedValue([{ open: 0 }]);
  });

  it('admits a resolved artist when green, with capacity and an open throttle', async () => {
    expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
      admit: true,
      reason: 'admit_resolved_artist',
    });
  });

  it('never triggers the heavy eligibility recompute: a cache miss holds', async () => {
    mocks.readCached.mockResolvedValue(null);
    expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
      admit: false,
      reason: 'hold_golden_path_not_green',
    });
  });

  it('does not trust a cached report that is not eligible even if it says ELIGIBLE', async () => {
    mocks.readCached.mockResolvedValue({
      eligible: false,
      verdict: 'ELIGIBLE',
    });
    expect((await decideGoldenPathAdmissionForArtist(artist)).admit).toBe(
      false
    );
    expect((await readGoldenPathTurnContext()).verdict).toBe('UNKNOWN');
  });

  it('preserves BLOCKED verdict from cached report when not eligible', async () => {
    mocks.readCached.mockResolvedValue({
      eligible: false,
      verdict: 'BLOCKED',
    });
    expect((await readGoldenPathTurnContext()).verdict).toBe('BLOCKED');
  });

  it('pauses admission while open bug reports pile up (support load)', async () => {
    mocks.bugReports.mockResolvedValue([{ open: 10 }]);
    expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
      admit: false,
      reason: 'hold_support_load',
    });
  });

  it('halves the daily budget under moderate support load', async () => {
    mocks.bugReports.mockResolvedValue([{ open: 4 }]);
    mocks.settings.mockResolvedValue({ ...roomy, autoAcceptedToday: 5 });
    expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
      admit: false,
      reason: 'hold_capacity_full',
    });
    mocks.settings.mockResolvedValue({ ...roomy, autoAcceptedToday: 4 });
    expect((await decideGoldenPathAdmissionForArtist(artist)).admit).toBe(true);
  });

  it('narrows, not opens, when the support load cannot be read', async () => {
    mocks.bugReports.mockRejectedValue(new Error('db down'));
    mocks.settings.mockResolvedValue({ ...roomy, autoAcceptedToday: 5 });
    expect((await decideGoldenPathAdmissionForArtist(artist)).reason).toBe(
      'hold_capacity_full'
    );
  });

  it.each([
    [{ ...roomy, autoAcceptEnabled: false }, 'hold_auto_accept_disabled'],
    [{ ...roomy, autoAcceptedToday: 10 }, 'hold_capacity_full'],
  ])('holds with the exact capacity reason', async (settings, reason) => {
    mocks.settings.mockResolvedValue(settings);
    expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
      admit: false,
      reason,
    });
  });

  it('lets our own account past a full day, but not past any other hold', async () => {
    const own = { isOwnAccount: true };
    mocks.settings.mockResolvedValue({ ...roomy, autoAcceptedToday: 10 });
    expect((await decideGoldenPathAdmissionForArtist(artist, own)).admit).toBe(
      true
    );
    mocks.bugReports.mockResolvedValue([{ open: 10 }]);
    expect((await decideGoldenPathAdmissionForArtist(artist, own)).reason).toBe(
      'hold_support_load'
    );
    mocks.bugReports.mockResolvedValue([{ open: 0 }]);
    mocks.learnings.mockResolvedValue(3);
    resetGoldenPathAdmissionCaches();
    expect((await decideGoldenPathAdmissionForArtist(artist, own)).reason).toBe(
      'hold_open_learnings'
    );
  });

  it('holds when the cohort-learnings throttle is closed or unreadable', async () => {
    mocks.learnings.mockResolvedValue(3);
    expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
      admit: false,
      reason: 'hold_open_learnings',
    });
    resetGoldenPathAdmissionCaches();
    mocks.learnings.mockResolvedValue(null);
    expect((await decideGoldenPathAdmissionForArtist(artist)).admit).toBe(
      false
    );
  });

  it('fails closed when settings cannot be read', async () => {
    mocks.settings.mockRejectedValue(new Error('db down'));
    const context = await readGoldenPathTurnContext();
    expect(context.holdReason).toBe('hold_capacity_full');
  });

  it('reads the throttle once per minute, not once per turn', async () => {
    await readGoldenPathTurnContext();
    await readGoldenPathTurnContext();
    expect(mocks.learnings).toHaveBeenCalledTimes(1);
  });

  describe('signup checks only (Tim, 2026-12-22: open signups)', () => {
    const now = new Date();
    const outreachOnly = new Set<string>(OUTREACH_ONLY_REQUIREMENT_IDS);
    function receipt(
      requirement: ConeEvidence['requirement'],
      status: ConeEvidence['status'] = 'green'
    ): ConeEvidence {
      return {
        detail: 'ok',
        maxAgeMs: 24 * 60 * 60_000,
        observedAt: new Date(now.getTime() - 60_000).toISOString(),
        ref: null,
        requirement,
        source: `test:${requirement}`,
        status,
      };
    }
    // Today's production shape: the 7 outreach-only receipts are missing.
    const signupOnly = () =>
      REVENUE_CONE_REQUIREMENTS.filter(item => !outreachOnly.has(item.id)).map(
        item => receipt(item.id)
      );

    it('admits a new artist when the safety checks pass and the other 7 do not', async () => {
      const report = evaluateAcquisitionEligibility({
        evidence: signupOnly(),
        now,
      });
      expect(report.eligible).toBe(false);
      mocks.readCached.mockResolvedValue(report);
      expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
        admit: true,
        reason: 'admit_resolved_artist',
      });
    });

    it.each(SIGNUP_ADMISSION_REQUIREMENT_IDS)(
      'keeps the artist on the waitlist when %s fails',
      async id => {
        mocks.readCached.mockResolvedValue(
          evaluateAcquisitionEligibility({
            evidence: [
              ...signupOnly().filter(item => item.requirement !== id),
              receipt(id, 'red'),
            ],
            now,
          })
        );
        expect(await decideGoldenPathAdmissionForArtist(artist)).toEqual({
          admit: false,
          reason: 'hold_golden_path_not_green',
        });
      }
    );

    it('still applies every hold on top of green signup checks', async () => {
      mocks.readCached.mockResolvedValue(
        evaluateAcquisitionEligibility({ evidence: signupOnly(), now })
      );
      mocks.settings.mockResolvedValue({ ...roomy, autoAcceptedToday: 10 });
      expect((await decideGoldenPathAdmissionForArtist(artist)).reason).toBe(
        'hold_capacity_full'
      );
      mocks.settings.mockResolvedValue({ ...roomy, autoAcceptEnabled: false });
      expect((await decideGoldenPathAdmissionForArtist(artist)).reason).toBe(
        'hold_auto_accept_disabled'
      );
      mocks.settings.mockResolvedValue(roomy);
      mocks.bugReports.mockResolvedValue([{ open: 10 }]);
      expect((await decideGoldenPathAdmissionForArtist(artist)).reason).toBe(
        'hold_support_load'
      );
      mocks.bugReports.mockResolvedValue([{ open: 0 }]);
      mocks.learnings.mockResolvedValue(3);
      resetGoldenPathAdmissionCaches();
      expect((await decideGoldenPathAdmissionForArtist(artist)).reason).toBe(
        'hold_open_learnings'
      );
      expect(
        (
          await decideGoldenPathAdmissionForArtist({
            spotifyArtistId: null,
            reach: 3_200,
          })
        ).reason
      ).toBe('hold_identity_unresolved');
    });
  });
});

describe('isolated staging signup', () => {
  const deploymentId = 'dpl_StagingTest';
  const commitSha = 'a'.repeat(40);
  const receipt = { deploymentId, commitSha, environment: 'preview' };
  const originalBoot = globalThis.__jovieStagingDatabaseBoot;
  const request = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    resetGoldenPathAdmissionCaches();
    mocks.readCached.mockResolvedValue(null);
    mocks.settings.mockResolvedValue(roomy);
    mocks.learnings.mockResolvedValue(0);
    mocks.bugReports.mockResolvedValue([{ open: 0 }]);
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://staging.jov.ie');
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', deploymentId);
    vi.stubEnv('DATABASE_URL', 'postgresql://ep-test.example.test/staging');
    vi.stubEnv('PROD_DATABASE_HOST', 'ep-live.example.test');
    assertStagingDatabaseIsolation(process.env);
    vi.stubGlobal(
      'fetch',
      request.mockImplementation(async () => Response.json(receipt))
    );
  });
  afterEach(() => {
    globalThis.__jovieStagingDatabaseBoot = originalBoot;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('checks the verified build for the anonymous turn, signed-in claim and reservation retry', async () => {
    expect((await readGoldenPathTurnContext()).verdict).toBe('ELIGIBLE');
    const decision = await decideGoldenPathAdmissionForArtist(artist, {
      waitForChecks: true,
    });
    expect(decision.admit).toBe(true);
    expect(
      await holdStaleGoldenPathAdmission(decision, { deferWhenUndecided: true })
    ).toEqual(decision);
    expect(request).toHaveBeenCalledTimes(3);
    expect(mocks.readCached).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(
      Response.json({ ...receipt, deploymentId: 'dpl_new' })
    );
    await expect(
      holdStaleGoldenPathAdmission(decision, { deferWhenUndecided: true })
    ).rejects.toMatchObject({ name: 'AdmissionUndecidedError' });
    expect(await readFreshAdmissionEvidenceHold()).toBe(
      'golden_path_not_green'
    );
  });
  it('keeps missing, failed and mismatched staging evidence undecided', async () => {
    request
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ ...receipt, commitSha: 'b'.repeat(40) })
      )
      .mockResolvedValueOnce(
        Response.json({ ...receipt, environment: 'production' })
      );
    for (let attempt = 0; attempt < 4; attempt++) {
      expect((await readGoldenPathTurnContext()).verdict).toBe('UNKNOWN');
    }
    expect(request).toHaveBeenCalledWith(
      'https://staging.jov.ie/api/health/build-info',
      expect.objectContaining({ redirect: 'error', cache: 'no-store' })
    );
  });

  it('preserves capacity and cohort holds', async () => {
    mocks.settings.mockResolvedValue({ ...roomy, autoAcceptedToday: 10 });
    expect((await readGoldenPathTurnContext()).holdReason).toBe(
      'hold_capacity_full'
    );
    mocks.learnings.mockResolvedValue(3);
    expect(await readFreshAdmissionEvidenceHold('new_signup')).toBe(
      'open_learnings'
    );
  });
  it.each([
    ['DATABASE_URL', 'postgresql://ep-live-pooler.example.test/staging'],
    ['DATABASE_URL', 'postgresql://ep-test.example.test/other'],
    ['PROD_DATABASE_HOST', ''],
    ['VERCEL_DEPLOYMENT_ID', 'dpl_other'],
  ])('fails closed when %s changes after boot', async (key, value) => {
    vi.stubEnv(key, value);
    expect((await readGoldenPathTurnContext()).verdict).toBe('UNKNOWN');
    expect(request).not.toHaveBeenCalled();
  });
  it.each([
    ['VERCEL_ENV', 'production'],
    ['NEXT_PUBLIC_APP_URL', 'https://branch.vercel.app'],
  ])(
    'keeps the real report authoritative outside staging (%s)',
    async (key, value) => {
      vi.stubEnv(key, value);
      mocks.readCached.mockResolvedValue({
        eligible: false,
        verdict: 'BLOCKED',
      });
      expect((await readGoldenPathTurnContext()).verdict).toBe('BLOCKED');
      expect(await readFreshAdmissionEvidenceHold('new_signup')).toBe(
        'golden_path_not_green'
      );
      expect(request).not.toHaveBeenCalled();
    }
  );
});
