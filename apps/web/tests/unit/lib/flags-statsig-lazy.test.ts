import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Statsig server SDK loads a native addon on import. The app shell reads
// only boolean app flags, so importing the flag modules must not load it.
const { sdkLoaded } = vi.hoisted(() => ({ sdkLoaded: vi.fn() }));

vi.mock('@statsig/statsig-node-core', () => {
  sdkLoaded();
  return {
    Statsig: vi.fn(function StatsigMock() {
      return {
        getExperiment: () => ({ value: {} }),
        getFeatureGate: () => ({
          getEvaluationDetails: () => ({ reason: 'Unrecognized' }),
          value: false,
        }),
        initialize: vi.fn().mockResolvedValue({ isSuccess: true }),
        shutdown: vi.fn().mockResolvedValue({ isSuccess: true }),
      };
    }),
    StatsigUser: { withUserID: (userID: string) => ({ userID }) },
  };
});

vi.mock('@/lib/env-server', () => ({
  env: { STATSIG_SERVER_SECRET: undefined, NODE_ENV: 'test' },
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => null }));
vi.mock('@/lib/error-tracking', () => ({ captureWarning: vi.fn() }));
vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_E2E_MODE: undefined },
}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
  headers: vi.fn(async () => new Headers()),
}));
vi.mock('@/lib/admin/roles', () => ({ isAdmin: vi.fn(async () => false) }));
vi.mock('@/lib/flags/overrides-store.server', () => ({
  getFlagOverrideMap: vi.fn(async () => ({})),
  revalidateFeatureFlags: vi.fn(),
  FEATURE_FLAGS_CACHE_TAG: 'feature-flags',
}));

describe('Statsig SDK loading', () => {
  beforeEach(() => {
    vi.resetModules();
    sdkLoaded.mockClear();
  });

  it('is not loaded by importing the server flags or the flag registry', async () => {
    const { getAppFlagValue } = await import('@/lib/flags/server');
    const { APP_FLAG_REGISTRY } = await import('@/lib/flags/registry');

    expect(getAppFlagValue).toEqual(expect.any(Function));
    expect(Object.keys(APP_FLAG_REGISTRY).length).toBeGreaterThan(0);
    expect(sdkLoaded).not.toHaveBeenCalled();
  });

  it('loads on the first Statsig gate check', async () => {
    const { checkGateForUser } = await import('@/lib/flags/server');
    expect(sdkLoaded).not.toHaveBeenCalled();

    await expect(checkGateForUser('user-1', 'some_gate')).resolves.toBe(false);
    expect(sdkLoaded).toHaveBeenCalledTimes(1);
  });
});
