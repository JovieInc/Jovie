import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { grantDogfoodAdminStepUp } from '../e2e/helpers/claim-dogfood-fixtures';

const sql = vi.hoisted(() => vi.fn());
vi.mock('@neondatabase/serverless', () => ({ neon: () => sql }));

let db: PGlite;
const email = DEFAULT_DEV_TEST_AUTH_EMAILS.admin;

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', 'postgresql://fixture/dogfood');
  vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
  db = new PGlite();
  await db.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY, email text, is_admin boolean, admin_expires_at timestamp
    );
    CREATE TABLE ba_verifications (
      id text PRIMARY KEY, identifier text, value text, expires_at timestamptz
    );
  `);
  sql.mockImplementation(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.reduce(
        (result, part, index) => result + (index ? '$' + index : '') + part,
        ''
      );
      return (await db.query(query, values)).rows;
    }
  );
});

afterEach(async () => {
  await db.close();
  vi.unstubAllEnvs();
});

it('refreshes an inherited expired admin grant only for the dogfood review and restores it afterward', async () => {
  await db.query(
    "INSERT INTO users VALUES ('00000000-0000-0000-0000-000000000001', $1, true, '2020-01-01')",
    [email]
  );
  const read = async () =>
    (
      await db.query(`
      SELECT is_admin AND (admin_expires_at IS NULL OR admin_expires_at > (now() AT TIME ZONE 'UTC')) AS allowed,
             admin_expires_at::text AS expiry,
             EXISTS (
               SELECT 1 FROM ba_verifications
               WHERE identifier = 'admin-step-up:sess_test_bypass_' || users.id
                 AND expires_at > now()
             ) AS stepped_up
      FROM users
    `)
    ).rows[0];

  const inherited = await read();
  expect(inherited).toMatchObject({ allowed: false, stepped_up: false });
  const revoke = await grantDogfoodAdminStepUp(email);
  expect(await read()).toMatchObject({ allowed: true, stepped_up: true });
  await revoke();
  expect(await read()).toEqual(inherited);
});

it('refuses to extend access when test-auth bypass is disabled', async () => {
  vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '0');
  sql.mockClear();
  await expect(grantDogfoodAdminStepUp(email)).rejects.toThrow(
    'dogfood test-auth persona'
  );
  expect(sql).not.toHaveBeenCalled();
});
