// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  assertPreviewCertificationReady,
  cleanupPreviewGoldenPathInvitations,
  issuePreviewGoldenPathInvitation,
} from '@/tests/e2e/helpers/golden-path-preview';

const NOW = 1_800_000_000_000;
const EMAIL = 'browse-ready+synthetic-prodcert-fresh123@jov.ie';
const ORIGIN = 'https://jovie-abc123xyz-jovie.vercel.app';
let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  const migrations = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(migrations, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(migrations, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
}, 120_000);

afterAll(async () => client?.close());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  for (const [name, value] of Object.entries({
    GOLDEN_PATH_PREVIEW_CERTIFICATION: '1',
    BASE_URL: ORIGIN,
    PLAYWRIGHT_TEST_BASE_URL: ORIGIN,
    EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: ORIGIN,
    EXPECTED_VERCEL_ENVIRONMENT: 'preview',
    EXPECTED_COMMIT_SHA: 'a'.repeat(40),
    DATABASE_URL: 'postgresql://isolated.db.invalid/jovie',
    PROD_DATABASE_HOST: 'production.db.invalid',
    PROD_DATABASE_HOSTS: '',
  }))
    vi.stubEnv(name, value);
  await client.exec('TRUNCATE users, waitlist_entries CASCADE');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const query = async (text: string, params: unknown[]) =>
  (await client.query<Record<string, unknown>>(text, params)).rows;

describe('Preview invitation fixture with production PostgreSQL schema', () => {
  it('persists one ordinary invited row with a hash and one-hour expiry', async () => {
    expect(assertPreviewCertificationReady()).toBe(ORIGIN);
    const invitation = await issuePreviewGoldenPathInvitation(query, EMAIL);
    expect(invitation.id).toMatch(/^[0-9a-f-]{36}$/u);
    expect(invitation.tokenHash).toMatch(/^[0-9a-f]{64}$/u);
    const { rows } = await client.query<{
      id: string;
      email: string;
      status: string;
      canonical: boolean;
      source: string;
      hash: string;
      expires_after_seconds: number;
    }>(`SELECT id, email, status, canonical, source,
        invite_token_hash AS hash,
        EXTRACT(EPOCH FROM (invite_token_expires_at - created_at))::int AS expires_after_seconds
        FROM waitlist_entries`);
    expect(rows).toEqual([
      {
        id: invitation.id,
        email: EMAIL,
        status: 'invited',
        canonical: true,
        source: 'golden_path_preview_invitation',
        hash: invitation.tokenHash,
        expires_after_seconds: 3600,
      },
    ]);
  });

  it('refuses a canonical-email collision without changing the existing real row', async () => {
    const existing = await query(
      `INSERT INTO waitlist_entries (email, email_normalized, status, source)
       VALUES ($1, $1, 'blocked', 'waitlist_form') RETURNING id`,
      [EMAIL]
    );
    await expect(
      issuePreviewGoldenPathInvitation(query, EMAIL)
    ).rejects.toThrow();
    const rows = await query(
      'SELECT id, status, source, invite_token_hash FROM waitlist_entries',
      []
    );
    expect(rows).toEqual([
      {
        id: existing[0]?.id,
        status: 'blocked',
        source: 'waitlist_form',
        invite_token_hash: null,
      },
    ]);
  });

  it.each([
    { EXPECTED_VERCEL_ENVIRONMENT: 'production' },
    { BASE_URL: 'https://jov.ie' },
    { DATABASE_URL: 'postgresql://production-pooler.db.invalid/jovie' },
    { PROD_DATABASE_HOST: '' },
  ])(
    'refuses unsafe custody before issuing or cleaning an invitation: %j',
    async changes => {
      for (const [name, value] of Object.entries(changes))
        vi.stubEnv(name, value);
      const execute = vi.fn(query);
      await expect(
        issuePreviewGoldenPathInvitation(execute, EMAIL)
      ).rejects.toThrow();
      await expect(
        cleanupPreviewGoldenPathInvitations(execute, [
          {
            id: '11111111-1111-4111-8111-111111111111',
            email: EMAIL,
            tokenHash: 'a'.repeat(64),
          },
        ])
      ).rejects.toThrow();
      expect(execute).not.toHaveBeenCalled();
    }
  );

  it.each([
    'customer@example.com',
    'browse-ready+clerk_test@jov.ie',
    'browse-admin+clerk_test@jov.ie',
  ])('refuses an arbitrary or permanent recipient: %s', async email => {
    const execute = vi.fn(query);
    await expect(
      issuePreviewGoldenPathInvitation(execute, email)
    ).rejects.toThrow('fresh canary identity');
    expect(execute).not.toHaveBeenCalled();
  });

  it('removes only its receipt-owned fixture and clears that synthetic user link', async () => {
    const owned = await issuePreviewGoldenPathInvitation(query, EMAIL);
    const neighbor = await issuePreviewGoldenPathInvitation(
      query,
      'browse-ready+synthetic-prodcert-neighbor123@jov.ie'
    );
    await query(
      "INSERT INTO users (email, user_status, waitlist_entry_id) VALUES ($1, 'waitlist_approved', $2)",
      [EMAIL, owned.id]
    );
    const real = await query(
      `INSERT INTO waitlist_entries (email, email_normalized, status, source)
       VALUES ('customer@example.com', 'customer@example.com', 'invited', 'waitlist_form') RETURNING id`,
      []
    );
    await cleanupPreviewGoldenPathInvitations(query, [owned]);
    await cleanupPreviewGoldenPathInvitations(query, [owned]);
    expect(
      await query('SELECT waitlist_entry_id FROM users WHERE email = $1', [
        EMAIL,
      ])
    ).toEqual([{ waitlist_entry_id: null }]);
    const remaining = await query(
      'SELECT id FROM waitlist_entries ORDER BY email',
      []
    );
    expect(remaining).toHaveLength(2);
    expect(remaining).toEqual(
      expect.arrayContaining([{ id: neighbor.id }, { id: real[0]?.id }])
    );
  });

  it('does not remove a fixture when the receipt hash or source does not match', async () => {
    const owned = await issuePreviewGoldenPathInvitation(query, EMAIL);
    await cleanupPreviewGoldenPathInvitations(query, [
      { ...owned, tokenHash: 'wrong-hash' },
    ]);
    expect(await query('SELECT id FROM waitlist_entries', [])).toEqual([
      { id: owned.id },
    ]);
    await query(
      "UPDATE waitlist_entries SET source = 'waitlist_form' WHERE id = $1",
      [owned.id]
    );
    await cleanupPreviewGoldenPathInvitations(query, [owned]);
    expect(await query('SELECT id, source FROM waitlist_entries', [])).toEqual([
      { id: owned.id, source: 'waitlist_form' },
    ]);
  });

  it('never reports an invitation when persistence returns no row', async () => {
    await expect(
      issuePreviewGoldenPathInvitation(async () => [], EMAIL)
    ).rejects.toThrow('not persisted');
  });
});
