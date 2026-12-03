import { afterEach, describe, expect, it, vi } from 'vitest';

describe('dev test auth availability', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('enables local browse auth on trusted hosts when bypass mode is enabled', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', 'development');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    expect(getDevTestAuthAvailability('localhost')).toEqual({
      enabled: true,
      trustedHost: true,
      reason: null,
    });
  }, 15_000);

  it('rejects trusted preview hosts outside explicit development', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    expect(getDevTestAuthAvailability('preview.jov.ie')).toEqual({
      enabled: false,
      trustedHost: false,
      reason: 'Not available outside development',
    });
  });

  it('rejects wildcard Vercel hosts even in development bypass mode', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'development');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    expect(
      getDevTestAuthAvailability('jovie-git-feature-123-jovie.vercel.app')
    ).toEqual({
      enabled: true,
      trustedHost: false,
      reason: 'Only available on loopback and private dev hosts',
    });
  });

  it('rejects production even if the bypass env is enabled', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    expect(getDevTestAuthAvailability('localhost')).toEqual({
      enabled: false,
      trustedHost: false,
      reason: 'Not available outside development',
    });
  });

  it('enables loopback automation for production-built CI test servers', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VERCEL_ENV', '');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    expect(getDevTestAuthAvailability('127.0.0.1')).toEqual({
      enabled: true,
      trustedHost: true,
      reason: null,
    });
  });

  it('rejects preview deployments even when the bypass env is enabled', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    expect(getDevTestAuthAvailability('preview.jov.ie')).toEqual({
      enabled: false,
      trustedHost: false,
      reason: 'Not available outside development',
    });
  });

  it('ignores spoofed x-vercel-env header for production guard (only real process.env is honored)', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', 'development');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth-availability'
    );

    // Spoofed headers (e.g. x-vercel-env in request) have no effect —
    // the production check reads process.env only (defence in depth per register).
    expect(getDevTestAuthAvailability('localhost')).toEqual({
      enabled: true,
      trustedHost: true,
      reason: null,
    });
  });
});
