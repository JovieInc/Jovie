// @vitest-environment node
/**
 * Outcome (JOV-18233, sending P0): a campaign audience filter selects the
 * chosen segment, and never its inverse.
 *
 * Two layers, both read back as the set of fans who would be messaged:
 * - the fan segment predicate (previewSegment), over a fixture audience where
 *   each fan misses exactly one condition;
 * - campaign scheduling against real Postgres (PGlite with every production
 *   migration): the queued fan_release_notifications rows are the audience.
 *   Audience delivery is closed by policy today, which is asserted first; the
 *   filter is then exercised with the policy opened, so it is right on the day
 *   it opens.
 */
import type { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown, policyOpen: false }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return h.db;
  },
}));
vi.mock('@/lib/idempotency', () => ({
  tryWithIdempotency: async (
    _key: string,
    _ttl: number,
    fn: () => unknown
  ) => ({
    success: true,
    data: await fn(),
  }),
}));
vi.mock('@/lib/outbound/audience-effect-policy', async importOriginal => {
  const actual =
    await importOriginal<
      typeof import('@/lib/outbound/audience-effect-policy')
    >();
  return {
    ...actual,
    denyAudienceEffect: (operation: unknown) =>
      h.policyOpen
        ? { dispatchAllowed: true }
        : actual.denyAudienceEffect(operation),
  };
});

import { previewSegment } from '@/lib/campaign-ops/fan-segments';
import type {
  FanActivityRecord,
  SegmentDefinition,
} from '@/lib/campaign-ops/types';
import { scheduleCampaignFanNotifications } from '@/lib/notifications/campaign-scheduling';
import {
  createMigratedPglite,
  insertRow,
} from '../../../helpers/ledger-race-pglite';

let client: PGlite;

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  h.db = migrated.db;
}, 60_000);
afterAll(async () => {
  await client?.close();
});
beforeEach(() => {
  h.policyOpen = false;
});

describe('fan segment predicate: chosen segment, never the inverse', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  const daysAgo = (d: number) =>
    new Date(now.getTime() - d * 86_400_000).toISOString();
  const definition: SegmentDefinition = {
    id: 'trance-buyers-recent',
    name: 'Recent trance buyers who click',
    dimensions: [
      'genre_affinity',
      'link_activity',
      'buyer',
      'subscriber',
      'recency',
    ],
    genreTags: ['trance'],
    minLinkClicks: 2,
    recencyDays: 30,
  };
  const fits: FanActivityRecord = {
    memberId: 'fits',
    eventType: 'click',
    genreTags: ['Trance', 'house'],
    linkClickCount: 2,
    isBuyer: true,
    isSubscriber: true,
    lastActiveAt: daysAgo(30),
  };
  // Each fan misses exactly one condition.
  const audience: FanActivityRecord[] = [
    fits,
    {
      ...fits,
      memberId: 'fits-too',
      lastActiveAt: daysAgo(1),
      linkClickCount: 9,
    },
    { ...fits, memberId: 'wrong-genre', genreTags: ['techno'] },
    { ...fits, memberId: 'no-genre', genreTags: [] },
    { ...fits, memberId: 'one-click', linkClickCount: 1 },
    { ...fits, memberId: 'not-buyer', isBuyer: false },
    { ...fits, memberId: 'buyer-unknown', isBuyer: undefined },
    { ...fits, memberId: 'not-subscriber', isSubscriber: false },
    { ...fits, memberId: 'stale', lastActiveAt: daysAgo(31) },
    { ...fits, memberId: 'bad-date', lastActiveAt: 'not-a-date' },
  ];

  it('selects exactly the fans that meet every condition', () => {
    const preview = previewSegment(definition, audience, {
      now,
      sampleSize: 50,
    });
    expect(preview.size).toBe(2);
    expect(preview.sampleMembers.map(m => m.memberId).sort()).toEqual([
      'fits',
      'fits-too',
    ]);
  });

  it('never selects the inverse: a segment of no conditions selects nobody', () => {
    const empty = previewSegment({ ...definition, dimensions: [] }, audience, {
      now,
    });
    expect(empty.size).toBe(0);
  });

  it('each single-condition segment selects its fans and excludes the ones that miss it', () => {
    const only = (dim: SegmentDefinition['dimensions'][number]) =>
      previewSegment({ ...definition, dimensions: [dim] }, audience, {
        now,
        sampleSize: 50,
      })
        .sampleMembers.map(m => m.memberId)
        .sort();
    const all = audience.map(a => a.memberId);
    const without = (...ids: string[]) =>
      all.filter(id => !ids.includes(id)).sort();
    expect(only('genre_affinity')).toEqual(without('wrong-genre', 'no-genre'));
    expect(only('link_activity')).toEqual(without('one-click'));
    expect(only('buyer')).toEqual(without('not-buyer', 'buyer-unknown'));
    expect(only('subscriber')).toEqual(without('not-subscriber'));
    expect(only('recency')).toEqual(without('stale', 'bad-date'));
  });
});

describe('campaign scheduling queues exactly the chosen segment', () => {
  async function audience() {
    const artist = crypto.randomUUID();
    const otherArtist = crypto.randomUUID();
    const confirmed = '2027-01-01T00:00:00.000Z';
    const fans = {
      alertsOn: {
        creator_profile_id: artist,
        confirmed_at: confirmed,
        preferences: { releaseDay: true },
      },
      generalOnly: {
        creator_profile_id: artist,
        confirmed_at: confirmed,
        preferences: { releaseDay: false, general: true },
      },
      unsubscribed: {
        creator_profile_id: artist,
        confirmed_at: confirmed,
        unsubscribed_at: confirmed,
        preferences: { releaseDay: true },
      },
      unconfirmed: {
        creator_profile_id: artist,
        confirmed_at: null,
        preferences: { releaseDay: true },
      },
      allOff: {
        creator_profile_id: artist,
        confirmed_at: confirmed,
        preferences: { releaseDay: false, general: false },
      },
      otherArtist: {
        creator_profile_id: otherArtist,
        confirmed_at: confirmed,
        preferences: { releaseDay: true },
      },
    };
    const ids: Record<keyof typeof fans, string> = {} as never;
    for (const [name, row] of Object.entries(fans)) {
      const id = crypto.randomUUID();
      ids[name as keyof typeof fans] = id;
      await insertRow(client, 'notification_subscriptions', {
        id,
        channel: 'email',
        email: `${name}-${id}@example.com`,
        ...row,
      });
    }
    return { artist, ids };
  }

  async function queued(campaignId: string) {
    const { rows } = await client.query<{ id: string }>(
      'select notification_subscription_id as id from fan_release_notifications where campaign_id = $1',
      [campaignId]
    );
    return rows.map(r => r.id).sort();
  }

  const schedule = (
    artist: string,
    campaignId: string,
    segment: 'all' | 'alertsOn'
  ) =>
    scheduleCampaignFanNotifications({
      creatorProfileId: artist,
      campaignId,
      segment,
      scheduledFor: new Date('2027-01-03T00:00:00Z'),
      releaseId: crypto.randomUUID(),
    });

  it('queues nobody while audience delivery is closed by policy', async () => {
    const { artist } = await audience();
    const campaignId = crypto.randomUUID();
    const result = await schedule(artist, campaignId, 'all');
    expect(result.policyBlocked?.dispatchAllowed).toBe(false);
    expect(await queued(campaignId)).toEqual([]);
  });

  it('"alertsOn" queues only confirmed, subscribed fans of this artist with release alerts on', async () => {
    h.policyOpen = true;
    const { artist, ids } = await audience();
    const campaignId = crypto.randomUUID();
    const result = await schedule(artist, campaignId, 'alertsOn');
    expect(await queued(campaignId)).toEqual([ids.alertsOn]);
    expect(result.scheduled).toBe(1);
  });

  it('"all" adds fans who only allow general alerts, and still never the excluded ones', async () => {
    h.policyOpen = true;
    const { artist, ids } = await audience();
    const campaignId = crypto.randomUUID();
    await schedule(artist, campaignId, 'all');
    expect(await queued(campaignId)).toEqual(
      [ids.alertsOn, ids.generalOnly].sort()
    );
  });

  it('a retry queues no one twice', async () => {
    h.policyOpen = true;
    const { artist, ids } = await audience();
    const campaignId = crypto.randomUUID();
    await schedule(artist, campaignId, 'alertsOn');
    const again = await schedule(artist, campaignId, 'alertsOn');
    expect(again).toMatchObject({ scheduled: 0, deduped: 1 });
    expect(await queued(campaignId)).toEqual([ids.alertsOn]);
  });
});
