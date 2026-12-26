import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  readAuthorizedDashboardAnalyticsMock: vi.fn(),
}));

vi.mock('@/lib/analytics/authorized-read', () => ({
  readAuthorizedDashboardAnalytics:
    hoisted.readAuthorizedDashboardAnalyticsMock,
}));

const modulePromise = import('@/lib/mobile/audience-highlights');

describe('buildMobileAudienceHighlights', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.readAuthorizedDashboardAnalyticsMock.mockImplementation(
      async (input: { range?: string }) => {
        if (input.range === '7d') {
          return {
            range: '7d',
            profileViewDays: [60, 0, 0, 0, 0, 0, 0, 0, 120, 0, 0, 0, 0, 0],
            view: 'traffic',
            analytics: {
              profile_views: 120,
              unique_users: 80,
              subscribers: 40,
              total_clicks: 55,
              listen_clicks: 21,
              top_cities: [],
              top_countries: [],
              top_referrers: [],
            },
          };
        }

        return {
          range: '30d',
          view: 'traffic',
          analytics: {
            profile_views: 300,
            top_cities: [],
            top_countries: [],
            top_referrers: [],
          },
        };
      }
    );
  });

  it('builds hero metric, delta, four stat tiles, and audience chat prompt', async () => {
    const { buildMobileAudienceHighlights } = await modulePromise;
    const payload = await buildMobileAudienceHighlights('user_123');

    expect(payload.rangeLabel).toBe('Last 7 days');
    expect(payload.heroLabel).toBe('Profile views');
    expect(payload.heroValue).toBe(120);
    expect(payload.heroDeltaLabel).toBe('+100% vs last week');
    expect(payload.statTiles).toHaveLength(4);
    expect(payload.statTiles.map(tile => tile.label)).toEqual([
      'Unique fans',
      'Subscribed fans',
      'Link clicks',
      'Listen clicks',
    ]);
    expect(payload.chatPrompt).toContain('audience');
  });

  it('never reports a missing source as zero views', async () => {
    const { buildMobileAudienceHighlights } = await modulePromise;
    hoisted.readAuthorizedDashboardAnalyticsMock.mockResolvedValueOnce({
      analytics: {
        profile_views: 0,
        evidence: {
          metrics: [{ metric: 'profile_views', availability: 'unavailable' }],
        },
      },
    });
    await expect(buildMobileAudienceHighlights('owner')).rejects.toThrow(
      'Profile views unavailable'
    );
  });

  it.each([
    { days: [0, 0, 0, 0, 0, 0, 0], total: 0, delta: null },
    { days: [0, 0, 0, 0, 17, 0, 0], total: 17, delta: null },
    {
      days: [10, 10, 10, 10, 10, 10, 10, 8, 7, 6, 5, 4, 3, 2],
      total: 35,
      delta: '-50% vs last week',
    },
    { days: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0], total: 1, delta: null },
  ])(
    'sums the last seven local days and compares only a measured week ($total)',
    async ({ days, total, delta }) => {
      hoisted.readAuthorizedDashboardAnalyticsMock.mockResolvedValue({
        range: '7d',
        profileViewDays: days,
        analytics: { profile_views: 999 },
      });
      const { buildMobileAudienceHighlights } = await modulePromise;
      const result = await buildMobileAudienceHighlights('owner');
      expect(result.profileViewsByDay).toEqual(days.slice(-7));
      expect(result.heroValue).toBe(total);
      expect(result.heroDeltaLabel).toBe(delta);
    }
  );

  it('omits the week-over-week delta when retention clamps both windows together', async () => {
    hoisted.readAuthorizedDashboardAnalyticsMock.mockResolvedValue({
      range: '7d',
      view: 'traffic',
      analytics: {
        profile_views: 120,
        unique_users: 80,
        subscribers: 40,
        total_clicks: 55,
        listen_clicks: 21,
        top_cities: [],
        top_countries: [],
        top_referrers: [],
      },
    });

    const { buildMobileAudienceHighlights } = await modulePromise;
    const payload = await buildMobileAudienceHighlights('user_123');

    expect(payload.heroValue).toBe(120);
    expect(payload.heroDeltaLabel).toBeNull();
    expect(payload.profileViewsByDay).toBeUndefined();
  });
});
