// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { hasRecentAdminMfaReverification } from '@/lib/admin/mfa';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { testAuthBypassSessionId } from '@/lib/auth/test-mode-constants';
import { grantDogfoodAdminStepUp } from '../../e2e/helpers/claim-dogfood-fixtures';

const adapters = vi.hoisted(() => ({
  neon: vi.fn(),
  database: { current: undefined as ReturnType<typeof drizzle> | undefined },
  auth: vi.fn(),
}));
const userId = '11111111-2222-4333-8444-555555555555';
const expiredAt = '2020-01-01 00:00:00';
const sessionId = testAuthBypassSessionId(userId);
const email = DEFAULT_DEV_TEST_AUTH_EMAILS.admin;

vi.mock('@neondatabase/serverless', () => ({ neon: adapters.neon }));
vi.mock('@/lib/db', () => ({
  get db() {
    return adapters.database.current;
  },
}));
vi.mock('@/lib/auth/cached', () => ({ getFreshAuth: adapters.auth }));
vi.mock('@/lib/auth/dev-test-auth.server', () => ({
  getCachedDevTestAuthSession: vi.fn(),
}));
vi.mock('@/lib/e2e/runtime', () => ({
  isVisualCaptureSyntheticAuthEnabled: () => false,
}));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => ({
    isAuthenticated: true,
    isAdmin: false,
    userId,
  }),
}));
vi.mock('@/lib/ovie/privacy-lock/server', () => ({
  assertOviePrivacyUnlocked: vi.fn(),
}));
vi.mock('@/lib/claim/claim-verification-review.server', () => ({
  listClaimVerifications: async () => [],
}));

const { GET } = await import('@/app/api/admin/claim-verifications/route');

let postgres: PGlite;

beforeAll(async () => {
  postgres = new PGlite();
  await postgres.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY,
      email text NOT NULL,
      is_admin boolean NOT NULL,
      admin_expires_at timestamp,
      user_status text NOT NULL,
      deleted_at timestamp
    );
    CREATE TABLE ba_verifications (
      id text PRIMARY KEY,
      identifier text NOT NULL,
      value text NOT NULL,
      expires_at timestamp NOT NULL
    );
  `);
  adapters.database.current = drizzle(postgres);
  adapters.neon.mockReturnValue(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.reduce(
        (sql, part, index) => sql + (index ? `$${index}` : '') + part,
        ''
      );
      return (await postgres.query(query, values)).rows;
    }
  );
  adapters.auth.mockResolvedValue({
    userId,
    sessionId,
  });
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/claim-fixture-test');
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await postgres?.close();
});

beforeEach(async () => {
  await postgres.exec('TRUNCATE users, ba_verifications');
});

function listPendingClaims() {
  return GET(
    new NextRequest(
      'http://localhost/api/admin/claim-verifications?status=pending_verification'
    )
  );
}

it('allows review during the dogfood fixture grant and restores the inherited expiry', async () => {
  await postgres.query(
    "INSERT INTO users VALUES ($1, $2, true, $3, 'active', null)",
    [userId, email, expiredAt]
  );
  expect((await listPendingClaims()).status).toBe(403);
  const revoke = await grantDogfoodAdminStepUp();
  try {
    expect((await listPendingClaims()).status).toBe(200);
    expect(await hasRecentAdminMfaReverification({ sessionId })).toBe(true);
  } finally {
    await revoke();
  }
  expect((await listPendingClaims()).status).toBe(403);
  expect(await hasRecentAdminMfaReverification({ sessionId })).toBe(false);
  expect(
    (await postgres.query('SELECT admin_expires_at::text AS expiry FROM users'))
      .rows
  ).toEqual([{ expiry: expiredAt }]);
});

it('does not grant the admin role to a non-admin fixture', async () => {
  await postgres.query(
    "INSERT INTO users VALUES ($1, $2, false, $3, 'active', null)",
    [userId, email, expiredAt]
  );
  await expect(grantDogfoodAdminStepUp()).rejects.toThrow(
    'No admin test user for step-up'
  );
  expect((await listPendingClaims()).status).toBe(403);
  expect(
    (await postgres.query('SELECT id FROM ba_verifications')).rows
  ).toEqual([]);
});
