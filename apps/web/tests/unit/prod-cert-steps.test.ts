import { appendFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import type { Page } from '@playwright/test';
import { redirect } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReleasesPage from '@/app/app/(shell)/releases/page';
import { buildLibraryViewRoute } from '@/constants/routes';
import { qualifyCheck } from '../../../../scripts/lib/prod-cert-evidence.mjs';
import {
  jankChecks,
  observationFrom,
} from '../../../../scripts/lib/prod-cert-truth.mjs';
import {
  assertImportedReleasesLocation,
  isOwnedWelcomeChatLocation,
  proveAnonymousTranscriptReadback,
  proveClaimReset,
  proveWelcomeChat,
} from '../e2e/helpers/golden-path-cone';
import {
  certStep,
  certStepBlocked,
  recordCertObservation,
} from '../e2e/utils/prod-cert-steps';

vi.mock('node:fs', () => ({ appendFileSync: vi.fn() }));
vi.mock('@neondatabase/serverless', () => ({ neon: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((destination: string) => {
    throw new Error(`REDIRECT:${destination}`);
  }),
}));

describe('certification browser evidence provenance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(neon).mockReset();
    // appendFileSync is mocked; this is an identifier, never an on-disk file.
    vi.stubEnv('PROD_CERT_STEPS_FILE', 'mocked-cert-steps.jsonl');
    vi.stubEnv('EXPECTED_VERCEL_ENVIRONMENT', 'preview');
    vi.stubEnv('EXPECTED_COMMIT_SHA', 'a'.repeat(40));
    vi.stubEnv('PROD_CERT_HARNESS_SHA', 'b'.repeat(40));
    vi.stubEnv('PROD_CERT_DEPLOYMENT_ID', 'dpl_preview');
    vi.stubEnv(
      'EXPECTED_VERCEL_DEPLOYMENT_ORIGIN',
      'https://preview-example.vercel.app'
    );
  });
  afterEach(() => vi.unstubAllEnvs());
  const row = () =>
    JSON.parse(String(vi.mocked(appendFileSync).mock.calls.at(-1)?.[1]));

  it('writes the actual Preview deployment and independently checked-out harness', async () => {
    await certStep(
      'claim',
      'cone-claim-intent-survives-auth',
      async () => 'owned'
    );
    expect(row()).toMatchObject({
      status: 'passed',
      evidence: {
        environment: 'preview',
        appSha: 'a'.repeat(40),
        harnessSha: 'b'.repeat(40),
        deploymentId: 'dpl_preview',
        origin: 'https://preview-example.vercel.app',
      },
    });
  });

  it('records absent identity as absent and preserves an explicit provider blocker', () => {
    vi.stubEnv('PROD_CERT_HARNESS_SHA', '');
    certStepBlocked(
      'checkout',
      'cone-checkout-success-truthful',
      'original checkout is still open',
      'provider'
    );
    expect(row()).toMatchObject({
      status: 'blocked',
      failureClass: 'provider',
      evidence: null,
    });
  });

  it.each(['production', 'preview'] as const)(
    'qualifies measured jank with the actual %s build identity and all samples',
    environment => {
      vi.stubEnv('EXPECTED_VERCEL_ENVIRONMENT', environment);
      vi.stubEnv('PROD_CERT_DEPLOYMENT_ID', `dpl_observed${environment}`);
      vi.stubEnv(
        'EXPECTED_VERCEL_DEPLOYMENT_ORIGIN',
        `https://${environment}-example.vercel.app`
      );
      recordCertObservation({
        surface: 'claim',
        contractId: 'jank.worst-frame-ms',
        dimension: 'longest-blocked-frame',
        value: 20,
        unit: 'ms',
        sampleSize: 3,
        samples: [10, 20, 210],
      });
      const emitted = row();
      const evidence = {
        environment,
        appSha: 'a'.repeat(40),
        harnessSha: 'b'.repeat(40),
        deploymentId: `dpl_observed${environment}`,
        origin: `https://${environment}-example.vercel.app`,
      };
      expect(emitted).toMatchObject({
        kind: 'observation',
        sampleSize: 3,
        samples: [10, 20, 210],
        evidence,
      });
      const checks = jankChecks(
        [observationFrom(emitted)],
        '2026-11-30T06:00:00.000Z'
      );
      expect(checks).toHaveLength(1);
      expect(
        qualifyCheck(checks[0], 'claim', {
          appSha: evidence.appSha,
          deploymentId: evidence.deploymentId,
        })
      ).toMatchObject({
        id: 'jank.worst-frame-ms',
        status: 'passed',
        evidence,
        summary: expect.stringContaining('worst load 210'),
      });
    }
  );

  it('keeps a passing measurement blocked when its harness identity is missing', () => {
    vi.stubEnv('PROD_CERT_HARNESS_SHA', '');
    recordCertObservation({
      surface: 'claim',
      contractId: 'jank.cls',
      dimension: 'layout-shift',
      value: 0,
      unit: 'score',
    });
    const emitted = row();
    expect(emitted).toMatchObject({ sampleSize: 1, evidence: null });
    const checks = jankChecks(
      [observationFrom(emitted)],
      '2026-11-30T06:00:00.000Z'
    );
    expect(checks).toHaveLength(1);
    expect(checks[0]?.status).toBe('passed');
    expect(
      qualifyCheck(checks[0], 'claim', { appSha: 'a'.repeat(40) })
    ).toMatchObject({
      status: 'blocked',
      evidence: null,
      failureClass: 'evidence',
      summary: expect.stringContaining(
        'missing or invalid environment/build identity'
      ),
    });
  });

  it('does not emit non-finite observations or write without a configured file', () => {
    for (const value of [Number.NaN, Infinity, -Infinity]) {
      recordCertObservation({
        surface: 'claim',
        contractId: 'jank.cls',
        dimension: 'layout-shift',
        value,
        unit: 'score',
      });
    }
    vi.stubEnv('PROD_CERT_STEPS_FILE', '');
    recordCertObservation({
      surface: 'claim',
      contractId: 'jank.cls',
      dimension: 'layout-shift',
      value: 0,
      unit: 'score',
    });
    expect(appendFileSync).not.toHaveBeenCalled();
  });

  it('does not misclassify an unrecognized thrown harness error as a product failure', async () => {
    await expect(
      certStep('checkout', 'checkout-entry-renders', async () => {
        throw new Error('worker disconnected');
      })
    ).rejects.toThrow('worker disconnected');
    expect(row()).toMatchObject({ status: 'failed', failureClass: 'unknown' });
  });

  it('records claim reset only after asynchronous fixture cleanup and database readback', async () => {
    const events: string[] = [];
    const readback = vi.fn(async () => {
      events.push('readback');
      return [{ count: 0 }];
    });
    vi.mocked(neon).mockReturnValue(
      readback as unknown as ReturnType<typeof neon>
    );
    await proveClaimReset(
      'mocked-neon-connection',
      ['run-owned-email'],
      async () => {
        events.push('cleanup-start');
        await Promise.resolve();
        events.push('cleanup-end');
      }
    );
    expect(events).toEqual(['cleanup-start', 'cleanup-end', 'readback']);
    expect(row()).toMatchObject({
      id: 'claim-journey-reset-readback',
      status: 'passed',
    });
  });

  it('records invitation cleanup failure in the required claim reset check', async () => {
    const readback = vi.fn(async () => [{ count: 0 }]);
    vi.mocked(neon).mockReturnValue(
      readback as unknown as ReturnType<typeof neon>
    );
    await expect(
      proveClaimReset(
        'mocked-neon-connection',
        ['run-owned-email'],
        async () => {
          throw new Error('run invitation cleanup failed');
        }
      )
    ).rejects.toThrow('run invitation cleanup failed');
    expect(readback).not.toHaveBeenCalled();
    expect(row()).toMatchObject({
      id: 'claim-journey-reset-readback',
      status: 'failed',
      summary: 'run invitation cleanup failed',
    });
    expect(vi.mocked(appendFileSync).mock.calls).toHaveLength(1);
  });

  it('accepts the real Releases redirect only on the pinned Preview', async () => {
    const origin = 'https://jovie-immutableproof-jovie.vercel.app';
    await expect(ReleasesPage()).rejects.toThrow('REDIRECT:');
    const destination = vi.mocked(redirect).mock.calls[0]?.[0] ?? '';
    expect(destination).toBe(buildLibraryViewRoute('releases'));
    expect(() =>
      assertImportedReleasesLocation(new URL(destination, origin).href, origin)
    ).not.toThrow();
  });

  it.each([
    'https://other-preview.vercel.app/app/library?view=releases',
    'https://jovie-immutableproof-jovie.vercel.app/app/releases',
    'https://jovie-immutableproof-jovie.vercel.app/app/library',
    'https://jovie-immutableproof-jovie.vercel.app/app/library?view=audio',
    'https://jovie-immutableproof-jovie.vercel.app/app/library?view=releases&view=audio',
  ])('rejects a different origin or Library view: %s', url => {
    expect(() =>
      assertImportedReleasesLocation(
        url,
        'https://jovie-immutableproof-jovie.vercel.app'
      )
    ).toThrow();
  });

  it('requires the owned welcome thread after the onboarding handoff', () => {
    const origin = 'https://jovie-immutableproof-jovie.vercel.app';
    expect(
      isOwnedWelcomeChatLocation(
        new URL('/app/chat/owned-thread?panel=profile&from=onboarding', origin),
        origin,
        'owned-thread'
      )
    ).toBe(true);
    for (const destination of [
      '/app/chat?from=onboarding',
      '/app/chat/other-thread?panel=profile&from=onboarding',
      '/app/chat/owned-thread?panel=profile',
      '/app/chat/owned-thread?panel=release&from=onboarding',
      'https://other-preview.vercel.app/app/chat/owned-thread?panel=profile&from=onboarding',
    ]) {
      expect(
        isOwnedWelcomeChatLocation(
          new URL(destination, origin),
          origin,
          'owned-thread'
        )
      ).toBe(false);
    }
  });

  describe('welcome chat after the interview is claimed', () => {
    const origin = 'https://preview-example.vercel.app';
    const interview = 'b07a66ee-bf49-46e9-a31e-79dd93c9dabc';
    const welcome = '101830a3-4780-42a4-ac94-184cf296a186';
    const route = `/app/chat/${welcome}?panel=profile&from=onboarding`;
    const thread = { sameUser: true, sameProfile: true, noSession: true };

    function handoff(
      payload = { conversationId: welcome, route },
      rows = [thread]
    ) {
      const sql = vi.fn().mockResolvedValue(rows);
      const click = vi.fn();
      const response = {
        url: () => `${origin}/api/onboarding/welcome-chat`,
        request: () => ({ method: () => 'POST' }),
        ok: () => true,
        json: async () => ({ success: true, ...payload }),
      };
      const waitForResponse = vi
        .fn<(_: (r: typeof response) => boolean) => Promise<typeof response>>()
        .mockResolvedValue(response);
      const waitForURL = vi.fn<(_: (url: URL) => boolean) => void>();
      const page = {
        getByTestId: (id: string) => ({ click: () => click(id) }),
        waitForResponse,
        waitForURL,
      } as unknown as Page;
      const done = proveWelcomeChat(
        sql as unknown as ReturnType<typeof neon<false, false>>,
        origin,
        {
          page,
          appUserId: 'user',
          profileId: 'profile',
          conversationId: interview,
        }
      );
      return { done, sql, click, waitForResponse, waitForURL, response };
    }

    it('binds Done to the successful same-origin POST, its distinct owned row and exact destination', async () => {
      const { done, sql, click, waitForResponse, waitForURL, response } =
        handoff();
      await done;
      expect(waitForResponse).toHaveBeenCalledBefore(click);
      expect(click).toHaveBeenCalledWith('onboarding-live-done');
      const [matches] = waitForResponse.mock.calls[0];
      expect(matches(response)).toBe(true);
      for (const override of [
        { url: () => 'https://other.example/api/onboarding/welcome-chat' },
        { url: () => `${origin}/api/onboarding/claim` },
        { request: () => ({ method: () => 'GET' }) },
        { ok: () => false },
      ]) {
        expect(matches({ ...response, ...override })).toBe(false);
      }
      expect(sql.mock.calls[0].slice(1)).toEqual(['user', 'profile', welcome]);
      const accepts = waitForURL.mock.calls[0][0];
      expect(accepts(new URL(origin + route))).toBe(true);
      expect(accepts(new URL(origin + route.replace(welcome, interview)))).toBe(
        false
      );
      expect(accepts(new URL(`${origin}${route}&extra=1`))).toBe(false);
    });

    it('rejects an interview response even when its route matches', async () => {
      const { done, sql } = handoff({
        conversationId: interview,
        route: route.replace(welcome, interview),
      });
      await expect(done).rejects.toThrow();
      expect(sql).not.toHaveBeenCalled();
    });

    it('rejects a response pointing at another thread', async () => {
      await expect(
        handoff({
          conversationId: welcome,
          route: route.replace(welcome, interview),
        }).done
      ).rejects.toThrow();
    });

    it.each([
      ['missing', []],
      ['wrong user', [{ ...thread, sameUser: false }]],
      ['wrong profile', [{ ...thread, sameProfile: false }]],
      ['interview session', [{ ...thread, noSession: false }]],
    ] as const)('rejects a %s welcome row', async (_label, rows) => {
      const { done, waitForURL } = handoff(undefined, [...rows]);
      await expect(done).rejects.toThrow();
      expect(waitForURL).not.toHaveBeenCalled();
    });
  });

  it('blocks claim reset when the journey stops before reaching a fixture identity', async () => {
    const cleanup = vi.fn();
    await proveClaimReset('unused-database-url', [], cleanup);

    expect(neon).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    expect(appendFileSync).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({
      surface: 'claim',
      id: 'claim-journey-reset-readback',
      status: 'blocked',
      failureClass: 'evidence',
    });
  });

  it('records the missing transcript as the onboarding failure', async () => {
    const query = vi.fn().mockResolvedValue([]);
    const sql = query as unknown as ReturnType<typeof neon<false, false>>;

    await expect(
      proveAnonymousTranscriptReadback(sql, 'client-message')
    ).rejects.toThrow(
      'Anonymous chat user message was not persisted exactly once'
    );

    expect(query).toHaveBeenCalledTimes(1);
    expect(row()).toMatchObject({
      surface: 'onboarding',
      id: 'onboarding-anonymous-transcript-readback',
      status: 'failed',
      failureClass: 'unknown',
    });
  });
});
