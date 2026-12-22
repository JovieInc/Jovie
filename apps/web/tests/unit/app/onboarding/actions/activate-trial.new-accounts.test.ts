import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

/** Who gets the trial is decided by one WHERE clause, so run it for real. */
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
}));
vi.mock('@/lib/db', async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  return { db: h.db };
});

import { activateTrial } from '@/app/onboarding/actions/activate-trial';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';

const HOUR = 60 * 60 * 1000;

async function seedAccount(openedAgoMs: number | null, plan = 'free') {
  const [user] = await h.db
    .insert(users)
    .values({
      email: 'artist@example.test',
      plan,
      isPro: plan === 'pro',
      userStatus: 'active',
    })
    .returning({ id: users.id });
  if (!user) throw new Error('seed failed');
  await h.db.insert(creatorProfiles).values({
    userId: user.id,
    creatorType: 'artist',
    username: 'artist',
    usernameNormalized: 'artist',
    onboardingCompletedAt:
      openedAgoMs === null ? null : new Date(Date.now() - openedAgoMs),
  });
  return user.id;
}
const readPlan = async (id: string) =>
  (await h.db.select().from(users).where(eq(users.id, id)))[0]?.plan;

beforeAll(async () => {
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await h.client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
}, 180_000);
afterAll(async () => h.client.close());
beforeEach(async () => {
  await h.client.exec('TRUNCATE users, creator_profiles CASCADE');
});

it.each([
  ['just opened', 0],
  ['opened an hour ago and retried', HOUR],
  ['not opened yet', null],
])('starts the trial for an account that %s', async (_label, openedAgo) => {
  const id = await seedAccount(openedAgo);

  await expect(activateTrial(id)).resolves.toBe(true);
  expect(await readPlan(id)).toBe('trial');
  // Once per account.
  await expect(activateTrial(id)).resolves.toBe(false);
});

it.each([
  ['opened before', 48 * HOUR, 'free'],
  ['already pays', 0, 'pro'],
])(
  'changes nothing for an account that %s',
  async (_label, openedAgo, plan) => {
    const id = await seedAccount(openedAgo, plan);

    await expect(activateTrial(id)).resolves.toBe(false);
    expect(await readPlan(id)).toBe(plan);
  }
);
