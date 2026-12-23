import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  store: new Map<string, { value: unknown; expiresAt: number }>(),
  redisDown: false,
}));

vi.mock('@/lib/redis', () => ({
  getRedis: () => {
    const live = (key: string) => {
      if (mocks.redisDown) throw new Error('redis down');
      const row = mocks.store.get(key);
      return row && row.expiresAt > Date.now() ? row : null;
    };
    return {
      get: async (key: string) => live(key)?.value ?? null,
      set: async (
        key: string,
        value: unknown,
        options: { ex: number; nx?: boolean }
      ) => {
        if (options.nx && live(key)) return null;
        if (mocks.redisDown) throw new Error('redis down');
        mocks.store.set(key, {
          value,
          expiresAt: Date.now() + options.ex * 1_000,
        });
        return 'OK';
      },
      del: async (key: string) => Number(mocks.store.delete(key)),
    };
  },
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => [{ open: 0 }] }) }),
  },
}));
vi.mock('@/lib/waitlist/settings', () => ({
  getWaitlistSettings: async () => ({
    autoAcceptEnabled: true,
    autoAcceptDailyLimit: 10,
    autoAcceptedToday: 0,
  }),
}));
vi.mock('@/lib/waitlist/cohort-learnings', () => ({
  countOpenCohortLearnings: async () => 0,
  MAX_OPEN_COHORT_LEARNINGS: 3,
}));

import {
  type AcquisitionEligibilityDeps,
  CONE_WORKFLOWS,
  defaultAcquisitionEligibilityDeps,
  getAcquisitionEligibility,
} from '@/lib/acquisition/eligibility.server';
import { SIGNUP_CHECK_WAIT_MS } from '@/lib/acquisition/eligibility-refresh.server';
import type { FounderFunnelData } from '@/lib/admin/founder-funnel';
import type { M2RevenuePathReceipt } from '@/lib/canaries/m2-revenue-path';
import {
  decideGoldenPathAdmissionForArtist,
  readGoldenPathTurnContext,
} from '@/lib/waitlist/golden-path-admission.server';

const START = new Date('2026-12-22T18:30:00.000Z');
const artist = { spotifyArtistId: '4Uwpa6zW3zzCSQvooQNksm', reach: 3_200 };
const admitted = { admit: true, reason: 'admit_resolved_artist' };
const held = { admit: false, reason: 'hold_golden_path_not_green' };
const undecided = { name: 'AdmissionUndecidedError' };

const canary = vi.fn();

function canaryReceipt(broken: { ok: false; unanswered?: true } | null = null) {
  const at = new Date().toISOString();
  return {
    steps: ['signed_out', 'claim', 'pro_checkout_199', 'activation'].map(
      name => ({
        durationMs: 1,
        evidence: [],
        finishedAt: at,
        name,
        ok: true,
        startedAt: at,
        ...(name === 'claim' ? broken : {}),
      })
    ),
  } as unknown as M2RevenuePathReceipt;
}

/** Production's checks, with everything but the live canary already passing. */
function stubChecks(deps: AcquisitionEligibilityDeps) {
  const passed = async () => ({
    checks: [{ durationMs: 1, name: 'check', ok: true }],
    pass: true,
    runAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    totalDurationMs: 1,
  });
  vi.spyOn(deps, 'runRevenuePathCanary').mockImplementation(canary);
  vi.spyOn(deps, 'readAuthSignupCanary').mockImplementation(passed);
  vi.spyOn(deps, 'readPublicProfileCanary').mockImplementation(passed);
  vi.spyOn(deps, 'readWorkflowRun').mockImplementation(async workflow => ({
    status: 'observed',
    // The buyer check has never run in production.
    run:
      workflow === CONE_WORKFLOWS.buyerEval
        ? null
        : {
            conclusion: 'success',
            createdAt: new Date(Date.now() - 3_600_000).toISOString(),
            headSha: null,
            url: null,
          },
  }));
  vi.spyOn(deps, 'readFunnel').mockImplementation(
    async () =>
      ({
        biggestDropOffKey: null,
        definitionVersion: 'founder-funnel.v2',
        errors: [],
        stages: [
          {
            conversionRate: null,
            count: 1,
            dropOff: null,
            key: 'accounts_created',
          },
        ],
        timeRange: '30d',
      }) as unknown as FounderFunnelData
  );
}

const claim = () =>
  decideGoldenPathAdmissionForArtist(artist, { waitForChecks: true });

describe('signup checks are renewed when the saved copy is missing (JOV-17805)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    mocks.store.clear();
    mocks.redisDown = false;
    canary.mockReset().mockImplementation(async () => canaryReceipt());
    stubChecks(defaultAcquisitionEligibilityDeps);
  });

  afterEach(async () => {
    await vi.advanceTimersByTimeAsync(120_000);
    vi.useRealTimers();
  });

  it('admits a normal artist when nothing is saved and every signup check is green', async () => {
    expect(await claim()).toEqual(admitted);
  });

  it('admits at every minute between two scheduled runs', async () => {
    await getAcquisitionEligibility({ fresh: true });
    for (let minute = 0; minute <= 30; minute += 1) {
      vi.setSystemTime(START.getTime() + minute * 60_000);
      expect(await claim(), `minute ${minute}`).toEqual(admitted);
    }
    expect(canary.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('still holds the artist when the renewed check is red', async () => {
    canary.mockImplementation(async () => canaryReceipt({ ok: false }));
    expect(await claim()).toEqual(held);
  });

  it('shares one check between many claims', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, claim));
    expect(results).toEqual(Array.from({ length: 50 }, () => admitted));
    expect(canary).toHaveBeenCalledTimes(1);
  });

  it('shares one check between server instances', async () => {
    vi.resetModules();
    const other = await import('@/lib/waitlist/golden-path-admission.server');
    const checks = await import('@/lib/acquisition/eligibility.server');
    stubChecks(checks.defaultAcquisitionEligibilityDeps);
    canary.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 2_000));
      return canaryReceipt();
    });
    const both = Promise.all([
      claim(),
      other.decideGoldenPathAdmissionForArtist(artist, { waitForChecks: true }),
    ]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await both).toEqual([admitted, admitted]);
    expect(canary).toHaveBeenCalledTimes(1);
  });

  it('leaves the artist undecided at the time limit, then admits on retry', async () => {
    canary.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 12_000));
      return canaryReceipt();
    });
    const first = expect(claim()).rejects.toMatchObject(undecided);
    await vi.advanceTimersByTimeAsync(SIGNUP_CHECK_WAIT_MS);
    await first;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await claim()).toEqual(admitted);
    expect(canary).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['throws', async () => Promise.reject(new Error('network down'))],
    [
      'gets no answer from the app',
      async () => canaryReceipt({ ok: false, unanswered: true }),
    ],
  ])('leaves the artist undecided when the check %s', async (_name, run) => {
    canary.mockImplementation(run);
    await expect(claim()).rejects.toMatchObject(undecided);

    canary.mockImplementation(async () => canaryReceipt());
    const retry = claim();
    await vi.advanceTimersByTimeAsync(SIGNUP_CHECK_WAIT_MS);
    expect(await retry).toEqual(admitted);
  });

  it('does not repeat a failing check for every retry', async () => {
    canary.mockImplementation(async () =>
      canaryReceipt({
        ok: false,
        unanswered: true,
      })
    );
    await expect(claim()).rejects.toMatchObject(undecided);
    const burst = Promise.allSettled(Array.from({ length: 20 }, claim));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(canary).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SIGNUP_CHECK_WAIT_MS);
    await burst;
    expect(canary).toHaveBeenCalledTimes(2);
  });

  it('still decides from a live check when the store is down', async () => {
    mocks.redisDown = true;
    expect(await claim()).toEqual(admitted);
  });

  it('never makes an anonymous chat wait, and starts one check for it', async () => {
    canary.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 2_000));
      return canaryReceipt();
    });
    const turns = await Promise.all([
      readGoldenPathTurnContext(),
      readGoldenPathTurnContext(),
    ]);
    expect(turns.map(turn => turn.verdict)).toEqual([null, null]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(canary).toHaveBeenCalledTimes(1);
    expect((await readGoldenPathTurnContext()).verdict).toBe('ELIGIBLE');
  });
});
