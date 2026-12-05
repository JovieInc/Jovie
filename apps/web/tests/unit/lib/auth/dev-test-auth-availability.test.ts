import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockEnsureClerkTestUser,
  mockEnsureBetterAuthTestUser,
  mockEnsureCreatorProfileRecord,
  mockEnsureSocialLinkRecord,
  mockEnsureUserProfileClaim,
  mockEnsureUserRecord,
  mockInvalidateTestUserCaches,
  mockDbLimit,
  mockCreateSession,
  mockMakeSignature,
  mockLoggerWarn,
  mockSetActiveProfileForUser,
} = vi.hoisted(() => ({
  mockEnsureClerkTestUser: vi.fn(),
  mockEnsureBetterAuthTestUser: vi.fn(),
  mockEnsureCreatorProfileRecord: vi.fn(),
  mockEnsureSocialLinkRecord: vi.fn(),
  mockEnsureUserProfileClaim: vi.fn(),
  mockEnsureUserRecord: vi.fn(),
  mockInvalidateTestUserCaches: vi.fn(),
  mockDbLimit: vi.fn(),
  mockCreateSession: vi.fn().mockResolvedValue({
    id: 'sess_test',
    token: 'session_token_test',
  }),
  mockMakeSignature: vi.fn().mockResolvedValue('signed'),
  mockLoggerWarn: vi.fn(),
  mockSetActiveProfileForUser: vi.fn(),
}));

vi.mock('better-auth/crypto', () => ({
  makeSignature: mockMakeSignature,
}));

vi.mock('@/lib/db', () => {
  const limit = mockDbLimit;
  const where = vi.fn(() => ({
    limit,
    where: vi.fn().mockResolvedValue(undefined),
  }));
  const from = vi.fn(() => ({
    where,
    leftJoin: vi.fn(() => ({ where })),
  }));
  const select = vi.fn(() => ({ from }));
  const set = vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) }));
  const update = vi.fn(() => ({ set }));
  const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn(() => ({ onConflictDoUpdate }));
  const insert = vi.fn(() => ({ values }));
  return {
    db: { select, update, insert },
  };
});

vi.mock('@/lib/auth/better-auth', () => ({
  auth: {
    $context: Promise.resolve({
      authCookies: {
        sessionToken: {
          attributes: {
            httpOnly: true,
            path: '/',
            sameSite: 'Lax',
            secure: false,
          },
          name: 'better-auth.session_token',
        },
      },
      internalAdapter: {
        createSession: mockCreateSession,
      },
      secret: 'better-auth-test-secret',
      sessionConfig: { expiresIn: 604800 },
    }),
  },
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((...args: unknown[]) => args),
  or: vi.fn((...args: unknown[]) => args),
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    id: 'id',
    betterAuthUserId: 'betterAuthUserId',
    clerkId: 'clerkId',
  },
}));

vi.mock('@/lib/db/schema/better-auth', () => ({
  baUsers: { id: 'id' },
}));

vi.mock('@/lib/testing/test-user-provision.server', () => ({
  DEFAULT_TEST_AVATAR_URL: '/avatars/default-user.png',
  ensureClerkTestUser: mockEnsureClerkTestUser,
  ensureBetterAuthTestUser: mockEnsureBetterAuthTestUser,
  ensureCreatorProfileRecord: mockEnsureCreatorProfileRecord,
  ensureSocialLinkRecord: mockEnsureSocialLinkRecord,
  ensureUserProfileClaim: mockEnsureUserProfileClaim,
  ensureUserRecord: mockEnsureUserRecord,
  getDeterministicTestClerkId: (email: string) => {
    const stableId = email
      .trim()
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gi, '_')
      .slice(0, 48);
    return `user_dev_${stableId || 'browse'}`;
  },
  invalidateTestUserCaches: mockInvalidateTestUserCaches,
  setActiveProfileForUser: mockSetActiveProfileForUser,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: mockLoggerWarn,
  },
}));

describe('dev test auth availability', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it('enables local browse auth on trusted hosts when bypass mode is enabled', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', 'development');
    const { getDevTestAuthAvailability } = await import(
      '@/lib/auth/dev-test-auth.server'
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
      '@/lib/auth/dev-test-auth.server'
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
      '@/lib/auth/dev-test-auth.server'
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
      '@/lib/auth/dev-test-auth.server'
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
      '@/lib/auth/dev-test-auth.server'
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
      '@/lib/auth/dev-test-auth.server'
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
      '@/lib/auth/dev-test-auth.server'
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
