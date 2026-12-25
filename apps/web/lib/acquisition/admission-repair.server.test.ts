// @vitest-environment node
import { expect, it, vi } from 'vitest';
import {
  type AcquisitionEligibilityDeps,
  getAcquisitionEligibility,
} from './eligibility.server';

const state = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  file: vi.fn(async () => ({ ok: true })),
  close: vi.fn(async () => ({ ok: true })),
  capture: vi.fn(),
  work: [] as Promise<unknown>[],
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/observability/build-info', () => ({
  resolveCommitSha: () => 'a'.repeat(40),
}));
vi.mock('@/lib/env-server', () => ({
  env: { VERCEL_ENV: 'production', LINEAR_API_KEY: 'fixture' },
}));
vi.mock('@/lib/redis', () => ({
  getRedis: () => ({
    get: async (k: string) => state.cache.get(k) ?? null,
    set: async (k: string, value: unknown, options?: { nx?: boolean }) => {
      if (options?.nx && state.cache.has(k)) return null;
      state.cache.set(k, value);
      return 'OK';
    },
    del: async (k: string) => state.cache.delete(k),
  }),
}));
vi.mock('@/lib/admin/founder-funnel', () => ({}));
vi.mock('@/lib/admin/ops-queries', () => ({
  getPublicProfileCanaryStatus: vi.fn(),
  getAuthSignupOnboardingCanaryStatus: vi.fn(),
}));
vi.mock('@/lib/canaries/m2-revenue-path', () => ({}));
vi.mock('@/lib/error-tracking', () => ({ captureError: state.capture }));
vi.mock('@/lib/customer-voice/after-response', () => ({
  runAfterResponse: (fn: () => Promise<unknown>) => state.work.push(fn()),
}));
vi.mock('../../../../scripts/lib/linear-issue-intake.mjs', () => ({
  upsertLinearIssueByTitleFingerprint: state.file,
  closeLinearIssueByFingerprint: state.close,
  remediationTriggersEnabled: () => true,
}));

it('opens one immediate repair for the same global hold and closes on signup recovery despite outreach gaps', async () => {
  const now = new Date(),
    at = now.toISOString();
  const canary = async () => ({
    pass: true,
    runAt: at,
    checks: [{ ok: true }],
  });
  let failed = true;
  const deps = {
    now: () => now,
    readPublicProfileCanary: canary,
    readAuthSignupCanary: canary,
    runRevenuePathCanary: async () => ({
      steps: ['signed_out', 'claim', 'pro_checkout_199', 'activation'].map(
        name => ({ name, ok: true, finishedAt: at })
      ),
    }),
    readWorkflowRun: async (file: string) => ({
      status: 'observed',
      run: {
        createdAt: at,
        conclusion:
          failed && file.startsWith('golden-path') ? 'failure' : 'success',
      },
    }),
    readFunnel: async () => ({
      definitionVersion: 'v1',
      stages: [{ key: 'entry', count: 1 }],
      errors: [],
    }),
    readCommerceDecision: async () => null,
  } as unknown as AcquisitionEligibilityDeps;
  const refresh = async () => {
    const report = await getAcquisitionEligibility({ fresh: true }, deps);
    await Promise.all(state.work);
    return report;
  };
  await refresh();
  await refresh();
  expect(state.file).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      fingerprint: 'signup-admission-payment-entitlement',
    })
  );
  expect(state.capture).toHaveBeenCalledOnce();
  failed = false;
  expect((await refresh()).eligible).toBe(false);
  await refresh();
  expect(state.close).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      fingerprint: 'signup-admission-payment-entitlement',
    })
  );
});
