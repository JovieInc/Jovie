// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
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
  claimPrebuiltProfileForUser,
  reservePrebuiltProfileForUser,
} from '@/lib/claim/finalize';
import type { DbOrTransaction } from '@/lib/db';
import { isCreatorRowPubliclyVisible } from '@/lib/profile/public-creator-visibility.server';
import { PRIVATE_LAUNCH_FIXTURE as f } from './private-launch-fixture.mts';
import { isProdcertCanaryEmail } from './prodcert-identities';
import { provisionPrivateLaunchFixture } from './provision-private-launch-fixture.server';

const pg = new PGlite();
const db = drizzle(pg);
const admitted = vi.hoisted(() => vi.fn());
vi.mock('../../../../scripts/claim-test-environment.mjs', () => ({
  checkPrivateFixtureDatabase: admitted,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (fn: (tx: DbOrTransaction) => Promise<unknown>) =>
    db.transaction(tx => fn(tx as unknown as DbOrTransaction)),
}));
const user = '8be4913b-4449-4560-8c2a-ed4cc0fa808b';
const other = '6db5fac0-e609-4159-bc59-ec2368419c47';
const provider = 'fixture-provider';
const entry = '734d8256-2482-4ecd-b220-89b6eb95d50f';
const input = { appUserId: user, providerId: provider };
const head = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
const countProfiles = async () =>
  (await pg.query('SELECT id FROM creator_profiles')).rows;

beforeAll(async () => {
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries)
    await pg.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
}, 120_000);
afterAll(() => pg.close());
afterEach(() => vi.unstubAllEnvs());
beforeEach(async () => {
  vi.stubEnv('DOGFOOD_RESOLVED_SHA', head);
  vi.stubEnv('CLAIM_EXPECTED_BRANCH_ID', 'br-local-fixture');
  vi.stubEnv('DATABASE_URL', 'postgres://unused:unused@127.0.0.1:1/postgres');
  vi.stubEnv('E2E_CLERK_ADMIN_USERNAME', undefined);
  admitted.mockReturnValue({ ok: true });
  await pg.exec(
    `SET neon.branch_id = 'br-local-fixture'; TRUNCATE users, ba_users, waitlist_entries, creator_profiles CASCADE`
  );
  await pg.query(
    "INSERT INTO waitlist_entries(id,email,email_normalized,status) VALUES ($1,$2,$2,'approved')",
    [entry, f.email]
  );
  await pg.query(
    "INSERT INTO waitlist_audit_logs(waitlist_entry_id,actor_type,to_status) VALUES ($1,'admin','approved')",
    [entry]
  );
  await pg.query(
    'INSERT INTO ba_users(id,email,email_verified,name) VALUES ($1,$2,true,$3)',
    [provider, f.email, 'Fixture']
  );
  await pg.query(
    "INSERT INTO users(id,email,better_auth_user_id,user_status,account_class,waitlist_entry_id) VALUES ($1,$2,$3,'onboarding_incomplete','internal',$4)",
    [user, f.email, provider, entry]
  );
  await pg.query(
    "INSERT INTO users(id,email,user_status) VALUES ($1,'customer@example.invalid','active')",
    [other]
  );
});

describe('private launch fixture', () => {
  it('refuses unresolved targets before connecting, with no input in either output', () => {
    const run = spawnSync(
      process.execPath,
      [
        '--conditions=react-server',
        '--import',
        'tsx',
        'scripts/provision-private-launch-fixture.ts',
        '--app-user-id',
        'private@example.invalid',
        '--provider-id',
        'redacted-input',
        '--apply',
      ],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          DATABASE_URL: 'not-a-db',
          NODE_ENV: 'test',
        },
        timeout: 10000,
      }
    );
    expect(run.error).toBeUndefined();
    expect(run.status).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toBe(
      'Private fixture refused. Verify isolated branch admission, exact account and unused handle.\n'
    );
  });
  it('plans by default and inserts exactly one non-public, unclaimed profile once', async () => {
    await pg.exec('SET default_transaction_read_only=on');
    try {
      expect(await provisionPrivateLaunchFixture(input)).toBe(
        'dry-run: one private row; nothing written'
      );
    } finally {
      await pg.exec('SET default_transaction_read_only=off');
    }
    expect(await countProfiles()).toEqual([]);
    const unrelated = () =>
      pg.query(`SELECT to_jsonb(u) AS row FROM users u ORDER BY id`);
    const original = (await unrelated()).rows;
    expect(await provisionPrivateLaunchFixture({ ...input, apply: true })).toBe(
      'provisioned: one private unclaimed row'
    );
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow();
    expect((await unrelated()).rows).toEqual(original);
    expect(
      (
        await pg.query(
          `SELECT id, username, user_id, is_claimed, is_public, is_verified, marketing_opt_out, claim_token, spotify_id, settings FROM creator_profiles`
        )
      ).rows
    ).toEqual([
      {
        id: f.profileId,
        username: f.handle,
        user_id: null,
        is_claimed: false,
        is_public: false,
        is_verified: false,
        marketing_opt_out: true,
        claim_token: null,
        spotify_id: null,
        settings: { isSyntheticTestProfile: true, searchable: false },
      },
    ]);
    expect(
      (
        await pg.query(`SELECT
      (SELECT count(*) FROM user_profile_claims) + (SELECT count(*) FROM profile_ownership_log) +
      (SELECT count(*) FROM creator_contacts) + (SELECT count(*) FROM creator_claim_invites) + (SELECT count(*) FROM social_links) +
      (SELECT count(*) FROM ba_verifications) + (SELECT count(*) FROM ba_sessions) AS writes`)
      ).rows
    ).toEqual([{ writes: 0 }]);
    expect(
      isCreatorRowPubliclyVisible({
        handle: f.handle,
        isPublic: false,
        settings: { isSyntheticTestProfile: true },
      })
    ).toBe(false);
    expect(isProdcertCanaryEmail(f.email)).toBe(false);
  });
  it('refuses unbound admission, stale builds, incorrect databases or branch IDs', async () => {
    admitted.mockReturnValueOnce({ ok: false });
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow();
    for (const [key, value] of [
      ['DOGFOOD_RESOLVED_SHA', 'bad'],
      ['DATABASE_URL', 'postgres://localhost/not-the-database'],
      ['CLAIM_EXPECTED_BRANCH_ID', 'br-other'],
    ]) {
      const previous = process.env[key];
      vi.stubEnv(key, value);
      await expect(
        provisionPrivateLaunchFixture({ ...input, apply: true })
      ).rejects.toThrow();
      vi.stubEnv(key, previous);
    }
    expect(await countProfiles()).toEqual([]);
  });
  it('does not adopt an existing profile or one referenced by another account', async () => {
    await pg.query('UPDATE users SET active_profile_id=$1 WHERE id=$2', [
      f.profileId,
      other,
    ]);
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow();
    await pg.query('UPDATE users SET active_profile_id=NULL WHERE id=$1', [
      other,
    ]);
    await pg.query(
      "INSERT INTO creator_profiles(username,username_normalized,user_id,creator_type) VALUES ($1,'legacy-normalization',$2,'artist')",
      [f.handle.toUpperCase(), other]
    );
    const prior = await countProfiles();
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow();
    expect(await countProfiles()).toEqual(prior);
  });
  it.each([
    'UPDATE ba_users SET email_verified=false',
    'UPDATE users SET account_class=NULL',
    'UPDATE users SET is_admin=true',
    "UPDATE users SET user_status='banned'",
    "UPDATE users SET plan='pro'",
    'DELETE FROM waitlist_audit_logs',
    "UPDATE waitlist_entries SET status='rejected'",
  ])('does not provision an ineligible subject: %s', async statement => {
    await pg.exec(statement);
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow();
    expect(await countProfiles()).toEqual([]);
  });
  it('refuses an active time-boxed admin grant', async () => {
    await pg.query(
      "UPDATE users SET is_admin=true, admin_expires_at='2099-01-01' WHERE id=$1",
      [user]
    );
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow('Private launch fixture unavailable.');
    expect(await countProfiles()).toEqual([]);
  });
  it('does not treat an expired admin grant as effective authority', async () => {
    await pg.query(
      "UPDATE users SET is_admin=true, admin_expires_at='2000-01-01' WHERE id=$1",
      [user]
    );
    await expect(provisionPrivateLaunchFixture(input)).resolves.toBe(
      'dry-run: one private row; nothing written'
    );
    expect(await countProfiles()).toEqual([]);
  });
  it('refuses the configured admin persona email even before a role is seeded', async () => {
    vi.stubEnv('E2E_CLERK_ADMIN_USERNAME', ` ${f.email.toUpperCase()} `);
    await expect(
      provisionPrivateLaunchFixture({ ...input, apply: true })
    ).rejects.toThrow('Private launch fixture unavailable.');
    expect(await countProfiles()).toEqual([]);
  });
  it('requires independently confirmed application and provider identities', async () => {
    for (const mismatch of [
      { appUserId: other },
      { providerId: 'different' },
    ]) {
      await expect(
        provisionPrivateLaunchFixture({ ...input, ...mismatch, apply: true })
      ).rejects.toThrow();
    }
    expect(await countProfiles()).toEqual([]);
  });
  it('does not permit reservation or claim by the expected user or anyone else', async () => {
    await provisionPrivateLaunchFixture({ ...input, apply: true });
    for (const userId of [user, other]) {
      const params = {
        userId,
        creatorProfileId: f.profileId,
        expectedUsername: f.handle,
        displayName: 'Fixture',
      };
      await expect(
        db.transaction(tx =>
          reservePrebuiltProfileForUser(
            tx as unknown as DbOrTransaction,
            params
          )
        )
      ).rejects.toThrow('[CLAIM_NOT_FOUND]');
      await expect(
        db.transaction(tx =>
          claimPrebuiltProfileForUser(tx as unknown as DbOrTransaction, {
            ...params,
            source: 'direct_profile_spotify_match',
          })
        )
      ).rejects.toThrow('[CLAIM_NOT_FOUND]');
    }
    expect(
      (await pg.query('SELECT is_public,user_id FROM creator_profiles')).rows
    ).toEqual([{ is_public: false, user_id: null }]);
  });
});
