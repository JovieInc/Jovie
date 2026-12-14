import fc from 'fast-check';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BIO_LINK_ACTIVATION_WINDOW_DAYS } from '@/lib/distribution/instagram-activation';
import { mockCounterWrites } from './visit-counter-fixture';

const mockPublicVisitLimiterGetStatus = vi.hoisted(() => vi.fn());
const mockPublicVisitLimiterLimit = vi.hoisted(() => vi.fn());
const mockDetectBot = vi.hoisted(() => vi.fn());
const mockRecordAnonymousBotMetric = vi.hoisted(() => vi.fn());
const mockDbSelect = vi.hoisted(() => vi.fn());
const mockDoesColumnExist = vi.hoisted(() => vi.fn());
const mockDoesTableExist = vi.hoisted(() => vi.fn());
const mockInvalidateColumnExistenceCache = vi.hoisted(() => vi.fn());
const mockWithSystemIngestionSession = vi.hoisted(() => vi.fn());
const mockCheckVisitRateLimit = vi.hoisted(() => vi.fn());
const mockIsTrackingTokenEnabled = vi.hoisted(() => vi.fn());
const mockCaptureWarning = vi.hoisted(() => vi.fn());
const mockCaptureError = vi.hoisted(() => vi.fn());
const mockRecordAudienceEvent = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);
const mockShouldExcludeSelfByProfileId = vi.hoisted(() => vi.fn());

vi.mock('@/lib/rate-limit', () => ({
  trackingClicksLimiter: {
    limit: vi.fn().mockResolvedValue({ success: true }),
  },
  trackingIpClicksLimiter: {
    limit: vi.fn().mockResolvedValue({ success: true }),
  },
  publicVisitLimiter: {
    getStatus: mockPublicVisitLimiterGetStatus,
    limit: mockPublicVisitLimiterLimit,
  },
  createRateLimitHeaders: vi.fn().mockReturnValue({}),
  rateLimitDenialStatus: (result: { unavailable?: boolean }) =>
    result.unavailable === true ? 503 : 429,
  rateLimitDenialMessage: (
    result: { unavailable?: boolean },
    exhausted: string,
    unavailable = 'This action is temporarily unavailable. Please try again later.'
  ) => (result.unavailable === true ? unavailable : exhausted),
}));

vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: mockDetectBot,
  recordAnonymousBotMetric: mockRecordAnonymousBotMetric,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect,
  },
  doesColumnExist: mockDoesColumnExist,
  doesTableExist: mockDoesTableExist,
  invalidateColumnExistenceCache: mockInvalidateColumnExistenceCache,
}));

vi.mock('@/lib/db/schema', () => ({
  audienceMembers: {},
  audienceReferrers: {},
  creatorProfiles: {},
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: mockWithSystemIngestionSession,
}));

vi.mock('@/lib/analytics/tracking-rate-limit', () => ({
  checkVisitRateLimit: mockCheckVisitRateLimit,
  getRateLimitHeaders: vi.fn().mockReturnValue({}),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureWarning: mockCaptureWarning,
  captureError: mockCaptureError,
}));

vi.mock('@/lib/analytics/tracking-token', () => ({
  isTrackingTokenEnabled: mockIsTrackingTokenEnabled,
  validateTrackingToken: vi.fn().mockReturnValue({ valid: true }),
}));

vi.mock('@/lib/utils/ip-extraction', () => ({
  extractClientIP: vi.fn().mockReturnValue('127.0.0.1'),
}));

vi.mock('@/lib/audience/block-check', () => ({
  isVisitorBlocked: vi.fn().mockResolvedValue(false),
}));

vi.mock('@/lib/audience/record-audience-event', () => ({
  recordAudienceEvent: mockRecordAudienceEvent,
}));

vi.mock('@/lib/analytics/self-exclusion', () => ({
  shouldExcludeSelfByProfileId: mockShouldExcludeSelfByProfileId,
}));

const { POST } = await import('@/app/api/audience/visit/route');
const { POST: trackClick } = await import('@/app/api/track/route');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe('POST /api/audience/visit', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockPublicVisitLimiterGetStatus.mockReturnValue({
      blocked: false,
      retryAfterSeconds: 0,
      limit: 100,
      remaining: 100,
    });
    mockPublicVisitLimiterLimit.mockResolvedValue({ success: true });
    mockDetectBot.mockReturnValue({ isBot: false });
    mockIsTrackingTokenEnabled.mockReturnValue(false);
    mockCheckVisitRateLimit.mockResolvedValue({ success: true });
    mockDoesColumnExist.mockResolvedValue(true);
    mockDoesTableExist.mockResolvedValue(true);
    mockCaptureWarning.mockReset();
    mockCaptureError.mockReset();
    mockShouldExcludeSelfByProfileId.mockResolvedValue(false);
  });

  it('returns 429 when rate limited', async () => {
    mockPublicVisitLimiterLimit.mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.error).toBe('Rate limit exceeded');
  });

  it('returns 503, not 429, when the IP rate-limit backend is unavailable', async () => {
    mockPublicVisitLimiterLimit.mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
      reason: 'Public Visit rate limiter is temporarily unavailable',
      unavailable: true,
      backend: 'unavailable',
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toBe('Visit tracking is temporarily unavailable.');
    expect(data.reason).toBe(
      'Public Visit rate limiter is temporarily unavailable'
    );
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 503, not 429, when the per-profile rate-limit backend is unavailable', async () => {
    mockPublicVisitLimiterLimit.mockResolvedValue({ success: true });
    mockCheckVisitRateLimit.mockResolvedValue({
      success: false,
      limit: 50_000,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
      reason:
        'Tracking Visits (Creator) rate limiter is temporarily unavailable',
      unavailable: true,
      backend: 'unavailable',
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toBe('Visit tracking is temporarily unavailable.');
    expect(mockRecordAudienceEvent).not.toHaveBeenCalled();
  });

  it('returns 400 when the request body is empty', async () => {
    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Invalid JSON');
    expect(mockWithSystemIngestionSession).not.toHaveBeenCalled();
  });

  it('silently filters bot traffic', async () => {
    mockDetectBot.mockReturnValue({ isBot: true, reason: 'User-Agent match' });
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const insertedValues: unknown[] = [];
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi.fn().mockImplementation(value => {
          insertedValues.push(value);
          return {
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          };
        }),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({ success: true, filtered: true });
    expect(mockPublicVisitLimiterLimit).not.toHaveBeenCalled();
    expect(mockCheckVisitRateLimit).not.toHaveBeenCalled();
    expect(mockRecordAnonymousBotMetric).toHaveBeenCalledWith(
      expect.objectContaining({ isBot: true }),
      'audience_visit'
    );
    expect(mockDbSelect).not.toHaveBeenCalled();
    expect(mockWithSystemIngestionSession).not.toHaveBeenCalled();
    expect(insertedValues).toHaveLength(0);
  });

  it('returns 403 when visitor is blocked', async () => {
    const { isVisitorBlocked } = await import('@/lib/audience/block-check');
    vi.mocked(isVisitorBlocked).mockResolvedValueOnce(true);

    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data.status).toBe('blocked');
    // Verify no downstream writes occurred
    expect(mockWithSystemIngestionSession).not.toHaveBeenCalled();
  });

  it('uses the resolved user agent for bot detection', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    mockWithSystemIngestionSession.mockImplementation(async callback => {
      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          }),
        }),
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'user-agent': 'Header User Agent',
      },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        userAgent: 'Body User Agent',
      }),
    });

    await POST(request);

    expect(mockDetectBot).toHaveBeenCalledWith(
      expect.any(NextRequest),
      '/api/audience/visit',
      expect.objectContaining({ userAgent: 'Body User Agent' })
    );
  });

  it('returns 400 for invalid payload', async () => {
    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'invalid-uuid' }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Invalid visit payload');
  });

  it('returns 404 when profile not found', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(404);
    expect(data.error).toBe('Creator profile not found');
  });

  it('returns 403 when profile is not public', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: false }]),
        }),
      }),
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data.error).toBe('Profile is not public');
  });

  it('handles duplicate daily view upsert without failing request', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi
        .fn()
        .mockReturnValueOnce({
          values: vi.fn().mockReturnValue({
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          }),
        })
        .mockReturnValueOnce({
          values: vi.fn().mockReturnValue({
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          }),
        });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
  });

  it('falls back when daily profile views conflict target is missing', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi
            .fn()
            .mockRejectedValue(
              new Error(
                '42P10: there is no unique or exclusion constraint matching the ON CONFLICT specification'
              )
            ),
          onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const mockUpdate = vi
        .fn()
        .mockReturnValueOnce({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        })
        .mockReturnValueOnce({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'daily_row' }]),
            }),
          }),
        })
        .mockReturnValueOnce({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  id: 'aud_123',
                  visits: 1,
                  latestActions: [],
                  referrerHistory: [],
                  engagementScore: 1,
                  geoCity: null,
                  geoCountry: null,
                  deviceType: 'unknown',
                  utmParams: {},
                },
              ]),
            }),
          }),
        }),
        insert: mockInsert,
        update: mockUpdate,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
  });

  it('skips recording when the authenticated owner views their own profile', async () => {
    mockShouldExcludeSelfByProfileId.mockResolvedValueOnce(true);
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({
      success: true,
      fingerprint: 'self-filtered',
    });
    expect(mockWithSystemIngestionSession).not.toHaveBeenCalled();
    expect(mockRecordAudienceEvent).not.toHaveBeenCalled();
  });

  it('records one daily profile view and N clicks for a visit followed by N clicks', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 12 }), async clickCount => {
        const profileId = '123e4567-e89b-12d3-a456-426614174000';
        const writes = mockCounterWrites(
          mockDbSelect,
          mockWithSystemIngestionSession,
          profileId
        );

        const visit = await POST(
          new NextRequest('http://localhost/api/audience/visit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profileId }),
          })
        );
        expect(visit.status).toBe(200);
        for (let i = 0; i < clickCount; i += 1) {
          const click = await trackClick(
            new NextRequest('http://localhost/api/track', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Cookie:
                  'jv_cc={"essential":true,"analytics":false,"marketing":false}',
              },
              body: JSON.stringify({
                handle: 'artist123',
                linkType: 'listen',
                target: 'https://open.spotify.com/artist/example',
              }),
            })
          );
          expect(click.status).toBe(200);
        }

        expect(writes).toEqual([
          'audience_member',
          'view',
          ...Array.from({ length: clickCount }, () => 'click'),
        ]);
      }),
      { examples: [[3]], numRuns: 20 }
    );
  });

  it('does not increment daily_profile_views for bot traffic', async () => {
    mockDetectBot.mockReturnValue({ isBot: true, reason: 'User-Agent match' });
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const dailyViewWrites: unknown[] = [];
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockImplementation(() => ({
        values: vi.fn().mockImplementation((value: Record<string, unknown>) => {
          if (typeof value.viewCount === 'number') {
            dailyViewWrites.push(value);
          }
          return {
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          };
        }),
      }));

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(dailyViewWrites).toHaveLength(0);
  });

  it('records visit for valid public profile', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi
          .fn()
          .mockReturnValueOnce({
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          })
          .mockReturnValueOnce({
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          }),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.fingerprint).toBeDefined();
  });

  it('uses schema-compatible visit writes when optional audience summary columns are absent', async () => {
    mockDoesColumnExist.mockImplementation(
      async (tableName: string, columnName: string) => {
        if (
          tableName === 'audience_members' &&
          (columnName === 'latest_referrer_url' ||
            columnName === 'latest_action_label')
        ) {
          return false;
        }

        return true;
      }
    );
    mockDoesTableExist.mockImplementation(async (tableName: string) => {
      return tableName === 'daily_profile_views';
    });
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const insertedValues: Record<string, unknown>[] = [];
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi.fn().mockImplementation((value: Record<string, unknown>) => {
          insertedValues.push(value);
          return {
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          };
        }),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        referrer: 'https://example.com/profile',
      }),
    });

    const response = await POST(request);
    const data = await response.json();
    const audienceMemberInsert = insertedValues.find(
      value => value.type === 'anonymous'
    );

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.degraded).toBeUndefined();
    expect(audienceMemberInsert).toBeDefined();
    expect(audienceMemberInsert).toEqual(
      expect.objectContaining({
        referrerHistory: expect.arrayContaining([
          expect.objectContaining({ url: 'https://example.com/profile' }),
        ]),
      })
    );
    expect(audienceMemberInsert).not.toHaveProperty('latestReferrerUrl');
    expect(mockDoesTableExist).toHaveBeenCalledWith('audience_referrers');
    expect(
      insertedValues.some(value => value.url === 'https://example.com/profile')
    ).toBe(false);
    expect(mockRecordAudienceEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: 'profile_visited',
        verb: 'visited',
      }),
      expect.objectContaining({
        includeLatestActionLabel: false,
      })
    );
    expect(mockCaptureError).not.toHaveBeenCalled();
  });

  it('retries visit persistence when stale column cache causes summary column writes', async () => {
    mockDoesColumnExist.mockResolvedValue(true);
    mockDoesTableExist.mockResolvedValue(true);
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const insertedValues: Record<string, unknown>[] = [];
    let sessionAttempt = 0;
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      sessionAttempt += 1;

      if (sessionAttempt === 1) {
        throw new Error('column "latest_referrer_url" does not exist');
      }

      const mockInsert = vi.fn().mockReturnValue({
        values: vi
          .fn()
          .mockImplementationOnce((value: Record<string, unknown>) => {
            insertedValues.push(value);
            return {
              onConflictDoNothing: vi.fn().mockReturnValue({
                returning: vi
                  .fn()
                  .mockResolvedValue([{ id: 'inserted_member' }]),
              }),
            };
          })
          .mockReturnValueOnce({
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          }),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        referrer: 'https://example.com/profile',
      }),
    });

    const response = await POST(request);
    const data = await response.json();
    const audienceMemberInsert = insertedValues.find(
      value => value.type === 'anonymous'
    );

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(sessionAttempt).toBe(2);
    expect(mockInvalidateColumnExistenceCache).toHaveBeenCalledWith(
      'audience_members',
      'latest_referrer_url'
    );
    expect(mockCaptureWarning).toHaveBeenCalledWith(
      '[audience/visit] audience_members summary column missing; retrying without optional column writes',
      expect.any(Error),
      { column: 'latest_referrer_url' }
    );
    expect(audienceMemberInsert).toBeDefined();
    expect(audienceMemberInsert).not.toHaveProperty('latestReferrerUrl');
    expect(mockCaptureError).not.toHaveBeenCalled();
  });

  it('fails closed when persistence fails after fingerprint resolution', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });
    mockWithSystemIngestionSession.mockRejectedValue(
      new Error('analytics persistence unavailable')
    );

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data).toEqual({ error: 'Unable to record visit' });
    expect(data.success).toBeUndefined();
    expect(data.degraded).toBeUndefined();
    expect(data.fingerprint).toBeUndefined();
    expect(mockCaptureError).toHaveBeenCalledWith(
      'Audience visit tracking failed',
      expect.any(Error),
      expect.objectContaining({
        route: '/api/audience/visit',
        method: 'POST',
      })
    );
    expect(mockCaptureWarning).not.toHaveBeenCalled();
  });

  it('writes one activated event for Instagram-sourced visits inside the activation window', async () => {
    const insideActivationWindow = new Date(
      Date.now() - (BIO_LINK_ACTIVATION_WINDOW_DAYS - 1) * MS_PER_DAY
    );

    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([
            {
              id: 'profile_123',
              isPublic: true,
              onboardingCompletedAt: insideActivationWindow,
            },
          ]),
        }),
      }),
    });

    const insertedValues: unknown[] = [];
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi.fn().mockImplementation(value => {
          insertedValues.push(value);
          if (
            typeof value === 'object' &&
            value !== null &&
            (value as { eventType?: unknown }).eventType === 'activated'
          ) {
            return {
              onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
            };
          }
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { viewCount?: unknown }).viewCount === 'number'
          ) {
            return {
              onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
            };
          }
          if (
            typeof value === 'object' &&
            value !== null &&
            (value as { audienceMemberId?: unknown }).audienceMemberId
          ) {
            return Promise.resolve(undefined);
          }
          return {
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          };
        }),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        referrer:
          'https://l.instagram.com/?u=https%3A%2F%2Fjov.ie%2Fartist-profile',
        utmParams: {
          content: 'bio',
          medium: 'social',
          source: 'instagram',
        },
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(insertedValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          creatorProfileId: '123e4567-e89b-12d3-a456-426614174000',
          dedupeKey: 'instagram:activated:123e4567-e89b-12d3-a456-426614174000',
          eventType: 'activated',
          metadata: expect.objectContaining({
            referrerHost: 'l.instagram.com',
            surface: 'onboarding',
            utmContent: 'bio',
            utmSource: 'instagram',
          }),
          platform: 'instagram',
        }),
      ])
    );
  });

  it('does not write an activated event after the seven-day window expires', async () => {
    const expiredActivationWindow = new Date(
      Date.now() - (BIO_LINK_ACTIVATION_WINDOW_DAYS + 5) * MS_PER_DAY
    );

    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([
            {
              id: 'profile_123',
              isPublic: true,
              onboardingCompletedAt: expiredActivationWindow,
            },
          ]),
        }),
      }),
    });

    const insertedValues: unknown[] = [];
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi
        .fn()
        .mockReturnValueOnce({
          values: vi.fn().mockImplementation(value => {
            insertedValues.push(value);
            return {
              onConflictDoNothing: vi.fn().mockReturnValue({
                returning: vi
                  .fn()
                  .mockResolvedValue([{ id: 'inserted_member' }]),
              }),
            };
          }),
        })
        .mockReturnValueOnce({
          values: vi.fn().mockImplementation(value => {
            insertedValues.push(value);
            return {
              onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
            };
          }),
        });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        utmParams: {
          content: 'bio',
          medium: 'social',
          source: 'instagram',
        },
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(
      insertedValues.some(
        value =>
          typeof value === 'object' &&
          value !== null &&
          (value as { eventType?: unknown }).eventType === 'activated'
      )
    ).toBe(false);
  });

  it('skips the activated event write when creator_distribution_events is missing', async () => {
    const insideActivationWindow = new Date(
      Date.now() - (BIO_LINK_ACTIVATION_WINDOW_DAYS - 1) * MS_PER_DAY
    );
    const missingTableError = new Error('Failed query');
    Object.assign(missingTableError, {
      cause: {
        code: '42P01',
        message: 'undefined table',
      },
    });

    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([
            {
              id: 'profile_123',
              isPublic: true,
              onboardingCompletedAt: insideActivationWindow,
            },
          ]),
        }),
      }),
    });

    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi
          .fn()
          .mockImplementation((value: Record<string, unknown>) => ({
            onConflictDoNothing:
              value.eventType === 'activated'
                ? vi.fn().mockRejectedValueOnce(missingTableError)
                : vi.fn().mockReturnValue({
                    returning: vi
                      .fn()
                      .mockResolvedValue([{ id: 'inserted_member' }]),
                  }),
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          })),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: mockInsert,
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        }),
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        referrer:
          'https://l.instagram.com/?u=https%3A%2F%2Fjov.ie%2Fartist-profile',
        utmParams: {
          content: 'bio',
          medium: 'social',
          source: 'instagram',
        },
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(mockCaptureWarning).toHaveBeenCalledWith(
      '[audience/visit] creator_distribution_events table missing; skipping activation write',
      expect.any(Error),
      { profileId: '123e4567-e89b-12d3-a456-426614174000' }
    );
  });

  it('preserves raced member geo when insert conflicts and visit has no geo', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });

    const updateSets: Record<string, unknown>[] = [];
    let audienceMemberSelectCount = 0;

    mockWithSystemIngestionSession.mockImplementation(async callback => {
      const mockInsert = vi.fn().mockReturnValue({
        values: vi
          .fn()
          .mockReturnValueOnce({
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([]),
            }),
          })
          .mockReturnValueOnce({
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          }),
      });

      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockImplementation(async () => {
                audienceMemberSelectCount += 1;
                if (audienceMemberSelectCount === 1) {
                  return [];
                }
                return [
                  {
                    id: 'aud_raced',
                    visits: 1,
                    latestActions: [],
                    referrerHistory: [],
                    engagementScore: 1,
                    geoCity: 'Austin',
                    geoCountry: 'US',
                    deviceType: 'mobile',
                    utmParams: {},
                    tags: [],
                  },
                ];
              }),
            }),
          }),
        }),
        insert: mockInsert,
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockImplementation((value: Record<string, unknown>) => {
            updateSets.push(value);
            return {
              where: vi.fn().mockResolvedValue(undefined),
            };
          }),
        }),
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(audienceMemberSelectCount).toBe(2);
    expect(updateSets).toHaveLength(1);
    expect(updateSets[0]).toMatchObject({
      geoCity: 'Austin',
      geoCountry: 'US',
    });
  });

  it('skips the aggregate write when daily_profile_views is missing', async () => {
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: 'profile_123', isPublic: true }]),
        }),
      }),
    });
    mockDoesTableExist.mockResolvedValue(false);
    mockWithSystemIngestionSession.mockImplementation(async callback => {
      await callback({
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            onConflictDoNothing: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'inserted_member' }]),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        }),
      });
    });

    const request = new NextRequest('http://localhost/api/audience/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(mockCaptureWarning).not.toHaveBeenCalled();
  });
});
