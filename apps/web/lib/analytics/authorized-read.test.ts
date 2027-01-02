import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  days: vi.fn(),
  cacheQueryMock: vi.fn(),
  invalidateCacheMock: vi.fn(),
  getDashboardAnalyticsForProfileMock: vi.fn(),
  getCurrentUserEntitlementsMock: vi.fn(),
}));

vi.mock('@/lib/analytics/authorized-profile', () => ({
  resolveAuthorizedAnalyticsProfile: async (userId: string) => ({
    userId,
    profileId: 'profile-123',
  }),
}));

vi.mock('@/lib/db/cache', () => ({
  cacheQuery: hoisted.cacheQueryMock,
  invalidateCache: hoisted.invalidateCacheMock,
}));

vi.mock('@/lib/db/queries/analytics', () => ({
  getProfileViewDays: hoisted.days,
  getDashboardAnalyticsForProfile: hoisted.getDashboardAnalyticsForProfileMock,
}));

vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: hoisted.getCurrentUserEntitlementsMock,
}));

import {
  readAuthorizedDashboardAnalytics,
  readAuthorizedProfileViews,
} from './authorized-read';

const WEB_ROOT = resolve(process.cwd());

function source(relativePath: string): string {
  return readFileSync(resolve(WEB_ROOT, relativePath), 'utf8');
}

describe('readAuthorizedDashboardAnalytics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.cacheQueryMock.mockImplementation(
      async (_key: string, fn: () => Promise<unknown>) => fn()
    );
    hoisted.getCurrentUserEntitlementsMock.mockResolvedValue({
      analyticsRetentionDays: 30,
    });
    hoisted.getDashboardAnalyticsForProfileMock.mockResolvedValue({
      profile_views: 12,
      top_cities: [{ city: 'Austin', count: 2 }],
    });
  });

  it.each([
    [7, 7],
    [13, 7],
    [14, 14],
    [30, 14],
  ])(
    'reads only retained local days for %i days',
    async (analyticsRetentionDays, expected) => {
      hoisted.getCurrentUserEntitlementsMock.mockResolvedValue({
        analyticsRetentionDays,
      });
      await readAuthorizedDashboardAnalytics({
        userId: 'owner',
        range: '7d',
        view: 'traffic',
        includeProfileViewDays: true,
      });
      expect(hoisted.days).toHaveBeenCalledWith(
        { userId: 'owner', profileId: 'profile-123' },
        expected
      );
    }
  );

  it('rejects a read that has no authenticated user', async () => {
    await expect(
      readAuthorizedDashboardAnalytics({ userId: '' })
    ).rejects.toThrow('Unauthorized');
    expect(hoisted.getDashboardAnalyticsForProfileMock).not.toHaveBeenCalled();
  });

  it('clamps the requested range to plan retention before querying', async () => {
    hoisted.getCurrentUserEntitlementsMock.mockResolvedValue({
      analyticsRetentionDays: 7,
    });

    const read = await readAuthorizedDashboardAnalytics({
      userId: 'user_123',
      range: '90d',
      view: 'full',
    });

    expect(read.range).toBe('7d');
    expect(hoisted.getDashboardAnalyticsForProfileMock).toHaveBeenCalledWith(
      { userId: 'user_123', profileId: 'profile-123' },
      '7d',
      'full'
    );
    expect(hoisted.cacheQueryMock).toHaveBeenCalledWith(
      'dashboard-analytics:v2:user_123:profile-123:full:7d',
      expect.any(Function),
      expect.any(Object)
    );
  });

  it('keeps an unbounded range when retention is unlimited', async () => {
    hoisted.getCurrentUserEntitlementsMock.mockResolvedValue({
      analyticsRetentionDays: null,
    });

    const read = await readAuthorizedDashboardAnalytics({
      userId: 'user_123',
      range: 'all',
      view: 'full',
    });

    expect(read.range).toBe('all');
    expect(hoisted.getDashboardAnalyticsForProfileMock).toHaveBeenCalledWith(
      { userId: 'user_123', profileId: 'profile-123' },
      'all',
      'full'
    );
  });

  it("falls back to Free's 30-day retention, never below it, when the entitlement lookup fails (JOV-17481)", async () => {
    hoisted.getCurrentUserEntitlementsMock.mockRejectedValue(
      new Error('billing down')
    );

    const read = await readAuthorizedDashboardAnalytics({
      userId: 'user_123',
      range: '90d',
    });

    expect(read.range).toBe('30d');
    expect(read.view).toBe('full');
  });

  it('normalizes missing leaderboards and invalidates on refresh', async () => {
    hoisted.getDashboardAnalyticsForProfileMock.mockResolvedValue({
      profile_views: 4,
      top_cities: undefined,
      top_countries: null,
      top_referrers: undefined,
      top_links: undefined,
    });

    const read = await readAuthorizedDashboardAnalytics({
      userId: 'user_123',
      range: '30d',
      view: 'traffic',
      forceRefresh: true,
    });

    expect(hoisted.invalidateCacheMock).toHaveBeenCalledWith(
      'dashboard-analytics:v2:user_123:profile-123:traffic:30d'
    );
    expect(read.analytics).toMatchObject({
      profile_views: 4,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
      top_links: [],
    });
  });

  it.each([
    ['unavailable', null],
    ['partial', null],
    ['measured_zero', 0],
  ] as const)(
    'respects %s evidence in agent quotes',
    async (availability, expected) => {
      hoisted.getDashboardAnalyticsForProfileMock.mockResolvedValue({
        profile_views: 0,
        evidence: {
          metrics: [{ metric: 'profile_views', availability, value: 0 }],
        },
      });
      await expect(readAuthorizedProfileViews('user_123')).resolves.toBe(
        expected
      );
    }
  );

  it('quotes agent profile views from the same default window', async () => {
    hoisted.getDashboardAnalyticsForProfileMock.mockResolvedValue({
      profile_views: 88,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
      top_links: [],
    });

    await expect(readAuthorizedProfileViews('user_123')).resolves.toBe(88);
    expect(hoisted.getDashboardAnalyticsForProfileMock).toHaveBeenCalledWith(
      { userId: 'user_123', profileId: 'profile-123' },
      '30d',
      'traffic'
    );
  });
});

describe('analytics read parity', () => {
  it('sends dashboard, mobile API, and agent through the authorized read', () => {
    const dashboardRoute = source('app/api/dashboard/analytics/route.ts');
    const mobileHighlights = source('lib/mobile/audience-highlights.ts');
    const chatContext = source('lib/chat/artist-context.server.ts');
    const mobileAgent = source('lib/mobile/chat/artist-context.ts');

    expect(dashboardRoute).toContain('readAuthorizedDashboardAnalytics');
    expect(dashboardRoute).not.toContain('getUserDashboardAnalytics');
    expect(mobileHighlights).toContain('readAuthorizedDashboardAnalytics');
    expect(mobileHighlights).not.toContain('getUserDashboardAnalytics');

    const chatFetch = chatContext.slice(
      chatContext.indexOf('async function fetchArtistContext(')
    );
    expect(chatFetch).toContain('readAuthorizedProfileViews');
    expect(chatFetch).not.toContain('creatorProfiles.profileViews');
    expect(mobileAgent).toContain('readAuthorizedProfileViews');
    expect(mobileAgent).not.toContain('creatorProfiles.profileViews');
  });
});
