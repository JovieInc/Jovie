// @vitest-environment node
/**
 * Creator email quotas hold under concurrent sends, on real PostgreSQL
 * (PGlite with the production migrations). A read-then-increment quota let
 * every concurrent send through; the conditional reservation does not.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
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

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock('@/lib/entitlements/creator-plan', () => ({
  getCreatorEntitlements: vi.fn(async () => ({ plan: 'free' })),
  getCreatorOwnerUserId: vi.fn(),
}));
vi.mock('@/lib/notifications/preferences', () => ({
  getNotificationPreferences: vi.fn(async () => ({
    channels: { email: true, sms: false, push: false },
    marketingEmails: true,
    dismissedNotificationIds: [],
  })),
  markNotificationDismissed: vi.fn(),
}));
vi.mock('@/lib/notifications/reputation', () => ({
  checkReputation: vi.fn(async () => ({ canSend: true })),
  recordSend: vi.fn(),
}));
vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: vi.fn(async () => ({ suppressed: false })),
  logDelivery: vi.fn(),
}));

import { reserveEmailQuota } from './quota';
import { sendNotification, setEmailProvider } from './service';

let client: PGlite;
let profileId: string;

beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  holder.db = drizzle(client);
  const { rows } = await client.query<{ id: string }>(
    `insert into creator_profiles (creator_type, username, username_normalized)
     values ('artist', 'quotaartist', 'quotaartist') returning id`
  );
  profileId = rows[0]!.id;
}, 120_000);

afterAll(async () => client?.close());

async function seedQuota(daily: number, monthly: number, sent = 0) {
  await client.query(
    `insert into creator_email_quotas
       (creator_profile_id, daily_limit, monthly_limit, daily_sent, monthly_sent, daily_reset_at, monthly_reset_at, has_custom_limits)
     values ($1, $2, $3, $4, $4, now() + interval '1 day', now() + interval '20 days', true)`,
    [profileId, daily, monthly, sent]
  );
}

async function counters() {
  const { rows } = await client.query<{
    daily_sent: number;
    monthly_sent: number;
  }>(
    'select daily_sent, monthly_sent from creator_email_quotas where creator_profile_id = $1',
    [profileId]
  );
  return rows[0];
}

beforeEach(async () => {
  await client.exec('delete from creator_email_quotas');
});

describe('creator email quota under concurrency', () => {
  it('never delivers past the daily cap when sends race', async () => {
    await seedQuota(3, 1_000);
    let delivered = 0;
    setEmailProvider({
      provider: 'gateway',
      async sendEmail() {
        // The provider call yields, so every racing send is in flight at once.
        await new Promise(resolve => setTimeout(resolve, 5));
        delivered += 1;
        return {
          channel: 'email',
          status: 'sent',
          provider: 'gateway',
          detail: `msg-${delivered}`,
        };
      },
    });

    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        sendNotification(
          {
            id: `n-${i}`,
            subject: 'Hi',
            text: 'Hi',
            channels: ['email'],
            category: 'transactional',
            emailRoute: {
              stream: 'transactional',
              purpose: 'release-day',
              consent: 'opt-in',
            },
            senderContext: {
              creatorProfileId: profileId,
              displayName: 'Artist',
              emailType: 'transactional',
            },
          },
          { email: `fan${i}@example.com` }
        )
      )
    );

    expect(delivered).toBe(3);
    expect(results.filter(r => r.delivered.length > 0)).toHaveLength(3);
    expect(await counters()).toEqual({ daily_sent: 3, monthly_sent: 3 });
  });

  it('holds the monthly cap and reports which cap refused the send', async () => {
    await seedQuota(100, 2);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => reserveEmailQuota(profileId))
    );
    expect(results.filter(r => r.allowed)).toHaveLength(2);
    expect(results.filter(r => !r.allowed).map(r => r.reason)).toEqual([
      'monthly_limit',
      'monthly_limit',
      'monthly_limit',
    ]);
    expect(await counters()).toEqual({ daily_sent: 2, monthly_sent: 2 });
  });

  it('starts a fresh day inside the reservation once the period has ended', async () => {
    await seedQuota(1, 1_000, 1);
    await client.query(
      `update creator_email_quotas set daily_reset_at = now() - interval '1 minute' where creator_profile_id = $1`,
      [profileId]
    );
    const results = await Promise.all([
      reserveEmailQuota(profileId),
      reserveEmailQuota(profileId),
    ]);
    expect(results.filter(r => r.allowed)).toHaveLength(1);
    expect((await counters())?.daily_sent).toBe(1);
  });
});
