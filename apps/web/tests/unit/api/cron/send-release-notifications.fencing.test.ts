// @vitest-environment node
/**
 * Release-day fan sends on real PostgreSQL (PGlite with the production
 * migrations): a crashed or stale sender never sends a fan a second message
 * and never overwrites a newer claim. Mirrors the formal model
 * scripts/formal/models/fan-notification-send.tla.ts.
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

const holder = vi.hoisted(() => ({
  db: null as unknown,
  allowed: true,
  sendNotification: vi.fn(),
  getBatchCreatorEntitlements: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock('@/lib/notifications/service', () => ({
  sendNotification: holder.sendNotification,
}));
vi.mock('@/lib/entitlements/creator-plan', () => ({
  getBatchCreatorEntitlements: holder.getBatchCreatorEntitlements,
}));
vi.mock('@/lib/env-server', () => ({
  env: { RESEND_API_KEY: 'synthetic-signing-fixture' },
}));
vi.mock('@/lib/outbound/audience-effect-policy', async importOriginal => {
  const actual =
    await importOriginal<
      typeof import('@/lib/outbound/audience-effect-policy')
    >();
  return {
    ...actual,
    // Production denies audience delivery; open it to reach the send path.
    denyAudienceEffect: (operation: unknown) =>
      ({
        ...actual.denyAudienceEffect(operation as never),
        dispatchAllowed: holder.allowed,
      }) as unknown as ReturnType<typeof actual.denyAudienceEffect>,
  };
});

import { sendPendingNotifications } from '@/app/api/cron/send-release-notifications/route';

let client: PGlite;
let creatorId: string;
let releaseId: string;

const ELEVEN_MINUTES_MS = 11 * 60 * 1000;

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

  const creator = await client.query<{ id: string }>(
    `insert into creator_profiles (creator_type, username, username_normalized, display_name, is_claimed, spotify_id, settings)
     values ('artist', 'fenceartist', 'fenceartist', 'Fence Artist', true, 'spotify-fence', '{"spotifyImportStatus":"complete"}')
     returning id`
  );
  creatorId = creator.rows[0]!.id;
  const release = await client.query<{ id: string }>(
    `insert into discog_releases (creator_profile_id, title, slug, release_date, source_type)
     values ($1, 'Night Drive', 'night-drive', (now() at time zone 'America/New_York')::date - 1, 'ingested')
     returning id`,
    [creatorId]
  );
  releaseId = release.rows[0]!.id;
  await client.query(
    `insert into providers (id, display_name) values ('spotify', 'Spotify') on conflict do nothing`
  );
  await client.query(
    `insert into provider_links (provider_id, owner_type, release_id, url)
     values ('spotify', 'release', $1, 'https://open.spotify.com/album/night-drive')`,
    [releaseId]
  );
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec('delete from fan_release_notifications');
  await client.exec('delete from notification_subscriptions');
  holder.sendNotification.mockReset();
  holder.getBatchCreatorEntitlements.mockReset().mockResolvedValue(
    new Map([
      [
        creatorId,
        {
          plan: 'pro',
          entitlements: {
            booleans: { canSendNotifications: true },
            limits: {},
          },
        },
      ],
    ])
  );
});

async function seedNotification(
  channel: 'email' | 'sms',
  row: { status: string; updatedAt: Date }
): Promise<string> {
  const sub = await client.query<{ id: string }>(
    `insert into notification_subscriptions (creator_profile_id, channel, email, phone, confirmed_at, preferences)
     values ($1, $2, $3, $4, now(), '{"releaseDay": true,"newMusic":true}')
     returning id`,
    [
      creatorId,
      channel,
      channel === 'email' ? 'fan@example.com' : null,
      channel === 'sms' ? '+15555550123' : null,
    ]
  );
  const notification = await client.query<{ id: string }>(
    `insert into fan_release_notifications
       (creator_profile_id, release_id, notification_subscription_id, notification_type, scheduled_for, status, dedup_key, updated_at)
     values ($1, $2, $3, 'release_day', now() - interval '1 hour', $4, $5, $6)
     returning id`,
    [
      creatorId,
      releaseId,
      sub.rows[0]!.id,
      row.status,
      `release_day:${releaseId}:${sub.rows[0]!.id}`,
      row.updatedAt.toISOString(),
    ]
  );
  return notification.rows[0]!.id;
}

async function readRow(id: string) {
  const { rows } = await client.query<{
    status: string;
    error: string | null;
    updated_at: Date;
  }>(
    'select status, error, updated_at from fan_release_notifications where id = $1',
    [id]
  );
  return rows[0]!;
}

const delivered = { delivered: ['email'], skipped: [], errors: [] };

describe('release-day fan sends: at most one message per fan', () => {
  it('retries an email left in sending by a crashed sender under the same provider idempotency key', async () => {
    // The crashed sender may already have reached the provider.
    const id = await seedNotification('email', {
      status: 'sending',
      updatedAt: new Date(Date.now() - ELEVEN_MINUTES_MS),
    });
    holder.sendNotification.mockResolvedValue(delivered);

    const result = await sendPendingNotifications();

    expect(result.sent).toBe(1);
    expect(holder.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        idempotencyKey: `fan-release-notification:${id}`,
      }),
      { email: 'fan@example.com' }
    );
    expect((await readRow(id)).status).toBe('sent');
  });

  it('fails an SMS left in sending by a crashed sender instead of texting the fan again', async () => {
    const id = await seedNotification('sms', {
      status: 'sending',
      updatedAt: new Date(Date.now() - ELEVEN_MINUTES_MS),
    });
    holder.sendNotification.mockResolvedValue({
      delivered: ['sms'],
      skipped: [],
      errors: [],
    });

    await sendPendingNotifications();

    expect(holder.sendNotification).not.toHaveBeenCalled();
    const row = await readRow(id);
    expect(row.status).toBe('failed');
    expect(row.error).toMatch(/outcome unknown/);
  });

  it('still recovers a stuck email row while failing a stuck SMS row in the same pass', async () => {
    const emailId = await seedNotification('email', {
      status: 'sending',
      updatedAt: new Date(Date.now() - ELEVEN_MINUTES_MS),
    });
    const smsId = await seedNotification('sms', {
      status: 'sending',
      updatedAt: new Date(Date.now() - ELEVEN_MINUTES_MS),
    });
    holder.sendNotification.mockResolvedValue(delivered);

    await sendPendingNotifications();

    expect(holder.sendNotification).toHaveBeenCalledTimes(1);
    expect((await readRow(emailId)).status).toBe('sent');
    expect((await readRow(smsId)).status).toBe('failed');
  });
});

describe('release-day fan sends: a stale sender never overwrites a newer claim', () => {
  it("drops the first sender's result once another sender has re-claimed the row", async () => {
    const id = await seedNotification('email', {
      status: 'pending',
      updatedAt: new Date(Date.now() - 60_000),
    });
    const newerClaim = new Date(Date.now() + 5 * 60_000);
    holder.sendNotification.mockImplementation(async () => {
      // While this sender is in the provider call, its claim is recovered
      // and a second sender claims the row.
      await client.query(
        `update fan_release_notifications set status = 'sending', updated_at = $2 where id = $1`,
        [id, newerClaim.toISOString()]
      );
      return { delivered: [], skipped: [], errors: [{ error: 'timeout' }] };
    });

    await sendPendingNotifications();

    const row = await readRow(id);
    expect(row.status).toBe('sending');
    expect(row.error).toBeNull();
  });

  it('never cancels a row another sender already sent', async () => {
    const id = await seedNotification('email', {
      status: 'pending',
      updatedAt: new Date(Date.now() - 60_000),
    });
    // The release moved to a future date: this sender decides to cancel.
    await client.query(
      `update discog_releases set release_date = now() + interval '7 days' where id = $1`,
      [releaseId]
    );
    // Meanwhile an overlapping run sends the row (after this run's fetch).
    holder.getBatchCreatorEntitlements.mockImplementation(async () => {
      await client.query(
        `update fan_release_notifications set status = 'sent', sent_at = now() where id = $1`,
        [id]
      );
      return new Map([
        [
          creatorId,
          {
            plan: 'pro',
            entitlements: {
              booleans: { canSendNotifications: true },
              limits: {},
            },
          },
        ],
      ]);
    });

    try {
      await sendPendingNotifications();
    } finally {
      await client.query(
        `update discog_releases set release_date = (now() at time zone 'America/New_York')::date - 1 where id = $1`,
        [releaseId]
      );
    }

    expect((await readRow(id)).status).toBe('sent');
  });
});

import { POST } from '@/app/api/notifications/unsubscribe/one-click/route';
import { verifyReleaseRecipient } from '@/lib/email/gateway/release-recipient';

it('rechecks the signed subscription, topic and audience on retry and immediately honors RFC 8058', async () => {
  const id = await seedNotification('email', {
    status: 'pending',
    updatedAt: new Date(),
  });
  holder.sendNotification.mockResolvedValue({
    delivered: [],
    skipped: [{ detail: 'stream-paused: hold' }],
    errors: [],
  });
  await sendPendingNotifications();
  expect((await readRow(id)).status).toBe('pending');
  const message = holder.sendNotification.mock.calls[0]![0];
  expect(message.emailRoute.stream).toBe('fan-alerts');
  const request = {
    ...message.emailRoute,
    fanArtistId: creatorId,
    headers: message.headers,
    to: 'fan@example.com',
  };
  expect(await verifyReleaseRecipient(request)).toBe(true);
  holder.allowed = false;
  try {
    expect(await verifyReleaseRecipient(request)).toBe(false);
  } finally {
    holder.allowed = true;
  }
  for (const change of [
    'preferences=\'{"newMusic":false,"releaseDay":true}\'',
    'confirmed_at=null',
  ]) {
    await client.exec(`update notification_subscriptions set ${change}`);
    expect(await verifyReleaseRecipient(request)).toBe(false);
    await client.exec(
      `update notification_subscriptions set preferences='{"newMusic":true,"releaseDay":true}',confirmed_at=now() - interval '1 minute'`
    );
  }
  const url = message.headers['List-Unsubscribe'].slice(1, -1);
  const post = (link: string) =>
    POST(
      new Request(link, {
        method: 'POST',
        body: 'List-Unsubscribe=One-Click',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      })
    );
  expect((await post(url + 'x')).status).toBe(400);
  expect(await verifyReleaseRecipient(request)).toBe(true);
  expect((await post(url)).status).toBe(200);
  expect(await verifyReleaseRecipient(request)).toBe(false);
});
