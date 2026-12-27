// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const client = new PGlite();
const database = drizzle(client);
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/proxy-state', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: database.transaction.bind(database),
}));

const env = {
  JOVIE_ENV: 'staging',
  DATABASE_URL: 'postgresql://ep-staging.example.test/db',
  PROD_DATABASE_HOST: 'ep-production.example.test',
  STAGING_TEST_ARTIST_EMAIL: 'fixture@example.test',
};
async function run(overrides = {}, apply = true) {
  const fixture = await import('../../scripts/staging-artist.server');
  for (const [key, value] of Object.entries({ ...env, ...overrides }))
    vi.stubEnv(key, value);
  return fixture.reconcileStagingArtist(apply);
}
beforeAll(async () => {
  const dir = 'drizzle/migrations';
  const { entries } = JSON.parse(
    readFileSync(dir + '/meta/_journal.json', 'utf8')
  );
  for (const { tag } of entries)
    await client.exec(
      readFileSync(dir + '/' + tag + '.sql', 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  await client.exec(`
 INSERT INTO waitlist_entries(email,email_normalized,status) VALUES ('fixture@example.test','fixture@example.test','waitlisted');
 INSERT INTO users(clerk_id,email,user_status,waitlist_entry_id) SELECT 'test',email,'waitlist_pending',id FROM waitlist_entries WHERE email='fixture@example.test';
 INSERT INTO creator_profiles(creator_type,username,username_normalized,display_name,is_public,waitlist_entry_id)
 SELECT 'artist','dogfoodstagingtest','dogfoodstagingtest','Demo',false,waitlist_entry_id FROM users WHERE clerk_id='test';
 INSERT INTO audience_members(creator_profile_id,display_name) SELECT id,'Leave alone' FROM creator_profiles WHERE username='dogfoodstagingtest';
 `);
}, 60000);
afterAll(() => {
  vi.unstubAllEnvs();
  return client.close();
});

it('refuses production even with the account configured, before any query', async () => {
  const query = vi.spyOn(client, 'query');
  await expect(
    run({ DATABASE_URL: 'postgresql://ep-production-pooler.example.test/db' })
  ).rejects.toThrow('verified database isolation');
  expect(query).not.toHaveBeenCalled();
  query.mockRestore();
});

async function rows(sql: string) {
  return (await client.query<Record<string, unknown>>(sql)).rows;
}
async function snapshot() {
  return Promise.all(
    [
      'users',
      'creator_profiles',
      'user_profile_claims',
      'waitlist_entries',
      'waitlist_audit_logs',
      'discog_releases',
      'discog_recordings',
      'discog_release_tracks',
      'creator_documents',
      'creator_document_revisions',
      'merch_cards',
      'tour_dates',
      'audience_members',
      'notification_subscriptions',
      'audience_actions',
    ].map(table => rows('select *,xmin::text from ' + table + ' order by id'))
  );
}
it('skips an unset address, rejects a mismatch and respects dry run', async () => {
  const before = await snapshot();
  expect(await run({ STAGING_TEST_ARTIST_EMAIL: ' ' })).toContain('skipped');
  await expect(
    run({ STAGING_TEST_ARTIST_EMAIL: 'other@example.test' })
  ).rejects.toThrow();
  await run({}, false);
  expect(await snapshot()).toEqual(before);
});
it('rolls back admission and Pro if another artist owns a reserved parent ID', async () => {
  await client.exec(`INSERT INTO creator_profiles(creator_type,username,username_normalized,display_name,is_public)
 VALUES ('artist','otherfixture','otherfixture','Other',false);
 INSERT INTO creator_documents(id,creator_profile_id,title) SELECT '859d1823-8989-41e9-bdf2-000000000040',id,'Other set list' FROM creator_profiles WHERE username='otherfixture'`);
  try {
    const before = await snapshot();
    await expect(run()).rejects.toThrow('another profile');
    expect(await snapshot()).toEqual(before);
  } finally {
    await client.exec(
      "DELETE FROM creator_profiles WHERE username='otherfixture'"
    );
  }
});

it('admits and seeds once and leaves every row untouched on replay', async () => {
  await run();
  const first = await snapshot();
  expect(first[0]).toMatchObject([
    {
      plan: 'pro',
      is_pro: true,
      user_status: 'waitlist_approved',
      stripe_subscription_id: null,
    },
  ]);
  expect(first[1]).toMatchObject([
    {
      is_claimed: true,
      is_public: false,
      owner_publication_choice: false,
      onboarding_completed_at: expect.anything(),
    },
  ]);
  expect(first[3]).toMatchObject([{ status: 'approved' }]);
  expect(first.map(list => list.length)).toEqual([
    1, 1, 1, 1, 1, 3, 3, 3, 1, 1, 1, 1, 13, 12, 2,
  ]);
  expect(first[5]?.map(row => row.status).sort()).toEqual([
    'draft',
    'released',
    'released',
  ]);
  expect(first[8]).toMatchObject([{ stage: 'private_draft' }]);
  expect(
    await rows(
      "select city from tour_dates where confirmation_status='confirmed' and start_date between now() and now()+interval '60 days'"
    )
  ).toEqual([{ city: 'Austin' }]);
  const fans =
    first[12]?.filter(row => row.display_name !== 'Leave alone') ?? [];
  expect(fans).toHaveLength(12);
  expect(fans.filter(row => row.geo_city === 'Austin')).toHaveLength(2);
  expect(fans.filter(row => row.purchase_count === 1)).toHaveLength(1);
  expect(
    await rows(
      "select display_name from audience_members where last_seen_at < now()-interval '90 days'"
    )
  ).toEqual([{ display_name: 'Dev Birch' }]);
  expect(
    first[13]?.every(row =>
      Object.values(row.preferences as Record<string, boolean>).every(
        value => value === false
      )
    )
  ).toBe(true);
  expect(first[14]?.[0]?.context).toMatchObject({
    ipAddress: '192.0.2.17',
    userAgent: expect.stringContaining('Pixel 8'),
  });
  for (const fan of fans)
    expect(fan.email ?? fan.phone).toMatch(
      /(@example\.com$|^\+151255501\d\d$)/
    );
  for (const key of [
    'confirmed_at',
    'artist_email_opt_in_at',
    'email',
    'phone',
  ]) {
    expect(first[13]?.some(row => row[key] === null)).toBe(true);
    expect(first[13]?.some(row => row[key] !== null)).toBe(true);
  }
  expect(new Set(first[14]?.map(row => row.audience_member_id)).size).toBe(2);
  expect(first[14]?.[0]?.context).toEqual(first[14]?.[1]?.context);
  await run();
  expect(await snapshot()).toEqual(first);
});
