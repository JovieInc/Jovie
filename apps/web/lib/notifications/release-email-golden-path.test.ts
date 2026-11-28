// @vitest-environment node
/**
 * Golden Path `release-email` works marker: a live release queues, renders
 * and dispatches one release email to a Pro artist's opted-in fan, through
 * the real schedule cron, send cron, notification service and template, into
 * the recording test sink. Nothing reaches the send gateway.
 *
 * Production keeps audience delivery closed by policy; these tests force the
 * policy open the same way the cron suites do, and one test proves that with
 * the real (closed) policy nothing is queued or dispatched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEntitlements } from '@/lib/entitlements/registry';

const NOW = new Date('2026-11-28T18:00:00Z');
const ARTIST_ID = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const RELEASE_ID = '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d';
const FAN_ID = '9e8d7c6b-5a49-4382-a716-f5e4d3c2b1a0';

const state = vi.hoisted(() => ({
  policyOpen: true,
  plan: 'pro' as 'pro' | 'free',
  outbox: [] as Array<Record<string, unknown>>,
  updates: [] as Array<Record<string, unknown>>,
  usage: { includedSent: 0 },
}));

const mocks = vi.hoisted(() => ({
  trackServerEvent: vi.fn(),
  getBatchCreatorEntitlements: vi.fn(),
  getCreatorEntitlements: vi.fn(),
}));

/**
 * In-memory stand-in for the drizzle client: reads are answered by table,
 * inserts into fan_release_notifications land in `state.outbox`, and the send
 * cron reads them back, so the two crons share one queue.
 */
vi.mock('@/lib/db', async () => {
  const schema = {
    analytics: await import('@/lib/db/schema/analytics'),
    content: await import('@/lib/db/schema/content'),
    dsp: await import('@/lib/db/schema/dsp-enrichment'),
    profiles: await import('@/lib/db/schema/profiles'),
    sender: await import('@/lib/db/schema/sender'),
  };
  const release = () => ({
    id: RELEASE_ID,
    creatorProfileId: ARTIST_ID,
    title: 'Night Drive',
    slug: 'night-drive',
    artworkUrl: null,
    releaseDate: new Date(NOW.getTime() - 60_000),
    sourceType: 'ingested',
  });
  const creator = () => ({
    id: ARTIST_ID,
    displayName: 'Luna Vale',
    isClaimed: true,
    ownerUserId: 'owner-1',
    settings: { spotifyImportStatus: 'complete' },
    spotifyId: 'spotify-artist-1',
    trialNotificationsSent: 0,
    username: 'lunavale',
    usernameNormalized: 'lunavale',
  });
  const fan = () => ({
    id: FAN_ID,
    creatorProfileId: ARTIST_ID,
    channel: 'email',
    email: 'fan@example.com',
    phone: null,
    name: 'Sam',
    preferences: { releaseDay: true },
  });

  function read(table: unknown, grouped: boolean): unknown[] {
    if (table === schema.content.discogReleases) return [release()];
    if (table === schema.profiles.creatorProfiles) return [creator()];
    if (table === schema.content.providerLinks) {
      return [
        {
          releaseId: RELEASE_ID,
          providerId: 'spotify',
          url: 'https://open.spotify.com/album/night-drive',
        },
      ];
    }
    if (table === schema.analytics.notificationSubscriptions) {
      return grouped
        ? [{ creatorProfileId: ARTIST_ID, verifiedSubscriberCount: 1 }]
        : [fan()];
    }
    if (table === schema.dsp.fanReleaseNotifications) {
      return state.outbox.filter(row => row.status === 'pending');
    }
    return [];
  }

  function chain(resolve: (calls: Map<string, unknown[]>) => unknown) {
    const calls = new Map<string, unknown[]>();
    const proxy: unknown = new Proxy(() => undefined, {
      get(_target, prop) {
        if (prop === 'then') {
          return (ok: (v: unknown) => void, fail: (e: unknown) => void) =>
            Promise.resolve()
              .then(() => resolve(calls))
              .then(ok, fail);
        }
        return (...args: unknown[]) => {
          calls.set(String(prop), args);
          return proxy;
        };
      },
    });
    return proxy;
  }

  return {
    db: {
      select: () =>
        chain(calls => read(calls.get('from')?.[0], calls.has('groupBy'))),
      insert: (table: unknown) =>
        chain(calls => {
          const values = calls.get('values')?.[0];
          if (table === schema.dsp.fanReleaseNotifications) {
            const rows = (values as Array<Record<string, unknown>>).map(
              (row, i) => ({ ...row, id: `notification-${i + 1}` })
            );
            state.outbox.push(...rows);
            return rows.map(row => ({ id: row.id }));
          }
          if (table === schema.sender.releaseEmailMonthlyUsage) {
            state.usage.includedSent += 1;
            return [{ includedSent: state.usage.includedSent }];
          }
          return [];
        }),
      update: (table: unknown) =>
        chain(calls => {
          const set = calls.get('set')?.[0] as Record<string, unknown>;
          if (table !== schema.dsp.fanReleaseNotifications) return [];
          state.updates.push(set);
          // Mirror the status guards in the crons' WHERE clauses: recovery
          // only touches stuck 'sending' rows, a claim only 'pending' rows.
          const from =
            set.status === 'pending'
              ? 'sending'
              : set.status === 'sending'
                ? 'pending'
                : null;
          const rows = state.outbox.filter(
            row => from === null || row.status === from
          );
          for (const row of rows) Object.assign(row, set);
          return calls.has('returning')
            ? rows.map(row => ({ id: row.id }))
            : undefined;
        }),
    },
  };
});

vi.mock('@/lib/outbound/audience-effect-policy', async importOriginal => {
  const actual =
    await importOriginal<
      typeof import('@/lib/outbound/audience-effect-policy')
    >();
  return {
    ...actual,
    denyAudienceEffect: (operation: unknown) => {
      const receipt = actual.denyAudienceEffect(operation);
      return state.policyOpen
        ? ({ ...receipt, dispatchAllowed: true } as unknown as typeof receipt)
        : receipt;
    },
  };
});

vi.mock('@/lib/entitlements/creator-plan', () => ({
  getBatchCreatorEntitlements: mocks.getBatchCreatorEntitlements,
  getCreatorEntitlements: mocks.getCreatorEntitlements,
  getCreatorOwnerUserId: vi.fn(),
}));
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: mocks.trackServerEvent,
}));
vi.mock('@/lib/env-server', () => ({ env: { CRON_SECRET: 'test-secret' } }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/notifications/preferences', () => ({
  getNotificationPreferences: vi.fn().mockResolvedValue({
    channels: { email: true, sms: true, push: false },
    marketingEmails: true,
    dismissedNotificationIds: [],
  }),
  markNotificationDismissed: vi.fn(),
}));
vi.mock('@/lib/notifications/reputation', () => ({
  checkReputation: vi.fn().mockResolvedValue({ canSend: true }),
  recordSend: vi.fn(),
}));
vi.mock('@/lib/notifications/quota', () => ({
  checkQuota: vi.fn().mockResolvedValue({ allowed: true }),
  incrementQuota: vi.fn(),
  reserveTrialFanEmail: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/lib/notifications/suppression', () => ({
  isEmailSuppressed: vi.fn().mockResolvedValue({ suppressed: false }),
  logDelivery: vi.fn(),
}));
vi.mock('@/lib/notifications/providers/sms/outbound-sms', () => ({
  sendOutboundSms: vi.fn(),
}));
vi.mock('@/lib/notifications/push', () => ({
  sendPushNotification: vi.fn(),
}));

import { scheduleReleaseNotifications } from '@/app/api/cron/schedule-release-notifications/route';
import { sendPendingNotifications } from '@/app/api/cron/send-release-notifications/route';
import { RecordingEmailProvider } from '@/lib/notifications/providers/recording-sink';
import { RELEASE_EMAIL_UPGRADE_REASON } from '@/lib/notifications/release-email-cap';
import { setEmailProvider } from '@/lib/notifications/service';

function entitlementsFor(plan: 'pro' | 'free') {
  // The current $12 Pro offer: no legacy fan-send price, so the resolver
  // leaves canSendNotifications false. Release emails still come with Pro.
  return {
    plan,
    entitlements: {
      ...getEntitlements(plan),
      booleans: {
        ...getEntitlements(plan).booleans,
        canSendNotifications: false,
      },
    },
  };
}

let sink: RecordingEmailProvider;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  state.policyOpen = true;
  state.outbox = [];
  state.updates = [];
  state.usage.includedSent = 0;
  mocks.trackServerEvent.mockReset().mockResolvedValue({
    ok: true,
    eventId: 'event-1',
    deduplicated: false,
  });
  mocks.getBatchCreatorEntitlements.mockImplementation(
    async () => new Map([[ARTIST_ID, entitlementsFor(state.plan)]])
  );
  mocks.getCreatorEntitlements.mockImplementation(async () =>
    entitlementsFor(state.plan)
  );
  sink = new RecordingEmailProvider();
  setEmailProvider(sink);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('release email Golden Path', () => {
  it("queues and renders one release email for a Pro artist's opted-in fan into the test sink", async () => {
    state.plan = 'pro';

    const scheduled = await scheduleReleaseNotifications();
    expect(scheduled.scheduled).toBe(1);
    expect(state.outbox).toHaveLength(1);
    expect(state.outbox[0]).toMatchObject({
      creatorProfileId: ARTIST_ID,
      releaseId: RELEASE_ID,
      notificationSubscriptionId: FAN_ID,
      notificationType: 'release_day',
      dedupKey: `release_day:${RELEASE_ID}:${FAN_ID}`,
      status: 'pending',
    });
    expect(mocks.trackServerEvent).toHaveBeenCalledWith(
      'release_notifications_queued',
      { profileId: ARTIST_ID, releaseId: RELEASE_ID, queued: 1 }
    );

    const sent = await sendPendingNotifications();
    expect(sent).toMatchObject({ sent: 1, failed: 0, skipped: 0 });
    expect(state.outbox[0]?.status).toBe('sent');
    expect(state.usage.includedSent).toBe(1);

    expect(sink.messages).toHaveLength(1);
    const email = sink.messages[0]!;
    expect(email).toMatchObject({
      to: 'fan@example.com',
      stream: 'transactional',
      purpose: 'release-day',
      consent: 'opt-in',
      fromName: 'Luna Vale via Jovie',
    });
    expect(email.subject).toBe('Luna Vale just dropped new music');
    expect(email.html).toContain('Night Drive');
    expect(email.html).toContain('https://open.spotify.com/album/night-drive');
    expect(email.text).toContain('Night Drive');

    // Running again sends nothing more: one email per fan per release.
    expect(await sendPendingNotifications()).toMatchObject({ processed: 0 });
    expect(sink.messages).toHaveLength(1);
  });

  it('gives a Free artist an upgrade state instead of an email', async () => {
    state.plan = 'free';
    expect(await scheduleReleaseNotifications()).toMatchObject({
      scheduled: 0,
    });
    expect(state.outbox).toHaveLength(0);

    state.outbox.push({
      id: 'notification-free',
      creatorProfileId: ARTIST_ID,
      releaseId: RELEASE_ID,
      notificationSubscriptionId: FAN_ID,
      notificationType: 'release_day',
      status: 'pending',
    });
    await sendPendingNotifications();
    expect(state.outbox[0]).toMatchObject({
      status: 'cancelled',
      error: RELEASE_EMAIL_UPGRADE_REASON,
    });
    expect(sink.messages).toHaveLength(0);
  });

  it('queues and dispatches nothing while audience delivery stays closed', async () => {
    state.policyOpen = false;
    state.plan = 'pro';
    expect(await scheduleReleaseNotifications()).toMatchObject({
      scheduled: 0,
      policyBlocked: { reason: 'audience_delivery_disabled' },
    });
    expect(await sendPendingNotifications()).toMatchObject({
      sent: 0,
      policyBlocked: { reason: 'audience_delivery_disabled' },
    });
    expect(state.outbox).toHaveLength(0);
    expect(sink.messages).toHaveLength(0);
  });
});
