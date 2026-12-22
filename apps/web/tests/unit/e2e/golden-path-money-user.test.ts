import type { PGlite } from '@electric-sql/pglite';
import type { NeonQueryFunction } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown,
}));

vi.mock('@/lib/db', async () => {
  const { PGlite: Client } = await import('@electric-sql/pglite');
  h.client = new Client();
  h.db = drizzle(h.client);
  return { db: h.db };
});

import { activateTrial } from '@/app/onboarding/actions/activate-trial';
import { resolveEffectivePlan } from '@/lib/entitlements/creator-plan';
import {
  endPublishedTrial,
  readMoneyUser,
} from '../../e2e/helpers/golden-path-money-user';

const RUN = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const account = { appUserId: RUN, betterAuthUserId: 'ba-run' };

const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) =>
  (await h.client.sql(strings, ...values))
    .rows) as unknown as NeonQueryFunction<false, false>;

async function productPlan(id: string) {
  const { rows } = await h.client.query<{
    plan: string;
    is_pro: boolean;
    trial_ends_at: Date;
  }>('SELECT plan, is_pro, trial_ends_at FROM users WHERE id = $1', [id]);
  const [row] = rows;
  return resolveEffectivePlan(row?.plan, row?.trial_ends_at, row?.is_pro);
}

describe('golden path money user', () => {
  beforeAll(async () => {
    await h.client.exec(`
      SET timezone = 'UTC';
      CREATE TABLE users (
        id uuid PRIMARY KEY, better_auth_user_id text, email text,
        is_pro boolean DEFAULT false, plan text DEFAULT 'free',
        stripe_customer_id text, stripe_subscription_id text, stripe_price_id text,
        trial_started_at timestamp, trial_ends_at timestamp,
        trial_notifications_sent integer DEFAULT 0, updated_at timestamp
      );
      CREATE TABLE creator_profiles (
        id uuid, user_id uuid, onboarding_completed_at timestamp
      );
    `);
  });
  afterAll(async () => h.client.close());
  beforeEach(async () => {
    await h.client.exec(`
      TRUNCATE users;
      INSERT INTO users (id, better_auth_user_id, email) VALUES
        ('${RUN}', 'ba-run', 'run@example.test'),
        ('${OTHER}', 'ba-other', 'other@example.test');
    `);
  });

  it('never reads a running trial as an unpaid account', async () => {
    await expect(activateTrial(RUN)).resolves.toBe(true);

    expect(await readMoneyUser(sql, RUN)).toMatchObject({
      isPro: false,
      plan: 'trial',
    });
    expect(await productPlan(RUN)).toBe('trial');
  });

  it("returns only the run's own account to Free, as the product resolves it", async () => {
    await activateTrial(RUN);
    await activateTrial(OTHER);

    await endPublishedTrial(sql, account);

    expect(await readMoneyUser(sql, RUN)).toMatchObject({
      isPro: false,
      plan: 'free',
    });
    expect(await productPlan(RUN)).toBe('free');
    expect(await productPlan(OTHER)).toBe('trial');
  });

  it('refuses an account that sign-up left without a trial, or a paying one', async () => {
    await expect(endPublishedTrial(sql, account)).rejects.toThrow(
      'did not start the published Pro trial'
    );

    await activateTrial(RUN);
    await expect(
      endPublishedTrial(sql, { ...account, betterAuthUserId: 'ba-other' })
    ).rejects.toThrow('did not start the published Pro trial');

    await h.client.exec(
      `UPDATE users SET plan = 'pro', is_pro = true WHERE id = '${RUN}'`
    );
    await expect(endPublishedTrial(sql, account)).rejects.toThrow(
      'did not start the published Pro trial'
    );
    expect(await readMoneyUser(sql, RUN)).toMatchObject({
      isPro: true,
      plan: 'pro',
    });
  });
});
