import { describe, expect, it, vi } from 'vitest';
import {
  __testing,
  getAudienceServerData,
} from '@/app/app/(shell)/dashboard/audience/audience-data';
import { audienceMembers } from '@/lib/db/schema/analytics';

vi.mock('next/cache', () => ({
  unstable_cache: (read: () => unknown, parts: string[]) => () => {
    const key = JSON.stringify(parts);
    if (expiredPage) {
      // Next returns the expired value once while refreshing in the background.
      pages.set(key, read());
      return expiredPage;
    }
    if (!pages.has(key)) pages.set(key, read());
    return pages.get(key);
  },
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (read: (tx: unknown) => unknown) => read({}),
}));

vi.mock('@/lib/db', () => ({ doesColumnExist: vi.fn() }));

function aliasedFieldName(value: unknown) {
  return typeof value === 'object' && value !== null && 'fieldAlias' in value
    ? String((value as { fieldAlias: unknown }).fieldAlias)
    : null;
}

function sqlChunks(value: unknown) {
  return typeof value === 'object' && value !== null && 'queryChunks' in value
    ? ((value as { queryChunks: unknown[] }).queryChunks ?? [])
    : [];
}

function buildCompatibility(
  columns: Parameters<typeof __testing.buildMemberSelectFields>[1]
) {
  return {
    selectFields: __testing.buildMemberSelectFields(false, columns),
    alertsOnCondition: __testing.segmentToCondition('alertsOn', columns),
  };
}

describe('audience data schema compatibility', () => {
  it('does not select alert columns or filter by them when they are unavailable', () => {
    const { selectFields, alertsOnCondition } = buildCompatibility({
      hasActiveAlerts: false,
      activeAlertChannels: false,
      lastAlertConfirmedAt: false,
    });

    expect(selectFields.hasActiveAlerts).not.toBe(
      audienceMembers.hasActiveAlerts
    );
    expect(selectFields.activeAlertChannels).not.toBe(
      audienceMembers.activeAlertChannels
    );
    expect(selectFields.lastAlertConfirmedAt).not.toBe(
      audienceMembers.lastAlertConfirmedAt
    );
    expect(aliasedFieldName(selectFields.hasActiveAlerts)).toBe(
      'has_active_alerts'
    );
    expect(aliasedFieldName(selectFields.activeAlertChannels)).toBe(
      'active_alert_channels'
    );
    expect(aliasedFieldName(selectFields.lastAlertConfirmedAt)).toBe(
      'last_alert_confirmed_at'
    );
    expect(sqlChunks(alertsOnCondition)).toHaveLength(1);
  });

  it('uses the real alert columns when the schema has them', () => {
    const { selectFields, alertsOnCondition } = buildCompatibility({
      hasActiveAlerts: true,
      activeAlertChannels: true,
      lastAlertConfirmedAt: true,
    });

    expect(selectFields.hasActiveAlerts).toBe(audienceMembers.hasActiveAlerts);
    expect(selectFields.activeAlertChannels).toBe(
      audienceMembers.activeAlertChannels
    );
    expect(selectFields.lastAlertConfirmedAt).toBe(
      audienceMembers.lastAlertConfirmedAt
    );
    expect(sqlChunks(alertsOnCondition)).toContain(
      audienceMembers.hasActiveAlerts
    );
  });
});

const pages = new Map<string, unknown>();
const snapshot = vi.hoisted(() => vi.fn());
vi.mock('@/app/app/(shell)/dashboard/audience/audience-columns', () => ({
  readWithAudienceColumns: snapshot,
}));
vi.mock('@/lib/audience/share-gate.server', () => ({
  loadSharedContactKeys: async () => ({ emails: new Map(), phones: new Map() }),
}));

it('shows a committed campaign on reopening the same newest page, even with a warm cache', async () => {
  let visits = 1;
  snapshot.mockImplementation(async () => ({
    mode: 'members',
    rows: [
      {
        id: 'guest',
        email: 'revoked@example.com',
        phone: '+15550100001',
        visits,
        utmParams: { campaign: 'cert-' + visits },
      },
    ],
  }));
  const read = (pageSize: string, sort = 'lastSeen') =>
    getAudienceServerData({
      userId: 'owner',
      selectedProfileId: 'artist',
      searchParams: { pageSize, sort, direction: 'desc' },
    });
  await read('20');
  await read('21');
  await read('21', 'visits');
  visits++;
  for (const size of ['20', '21']) {
    expect((await read(size)).rows[0]).toMatchObject({
      visits: 2,
      email: null,
      phone: null,
      emailVisibleToArtist: false,
      utmParams: { campaign: 'cert-2' },
    });
  }
  await read('21', 'visits');
  expect(snapshot).toHaveBeenCalledTimes(5);
});

let expiredPage: unknown;
it('shows the latest visitor on the first default list read after cache expiry', async () => {
  expiredPage = { mode: 'members', rows: [{ id: 'previous' }] };
  snapshot.mockResolvedValue({ mode: 'members', rows: [{ id: 'latest' }] });
  try {
    const first = await getAudienceServerData({
      userId: 'owner',
      selectedProfileId: 'artist',
      searchParams: {},
    });
    expect(first.rows[0]?.id).toBe('latest');
  } finally {
    expiredPage = undefined;
  }
});
