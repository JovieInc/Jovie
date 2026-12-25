import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPublicClickLimiterGetStatus = vi.hoisted(() => vi.fn());
const mockPublicClickLimiterLimit = vi.hoisted(() => vi.fn());
const capturedInsertValues = vi.hoisted(() => [] as unknown[]);
const mockDetectBot = vi.hoisted(() => vi.fn());
const mockRecordAnonymousBotMetric = vi.hoisted(() => vi.fn());
const mockShouldExcludeSelfByProfileId = vi.hoisted(() => vi.fn());
const mockDbSelect = vi.hoisted(() => vi.fn());
const mockCheckClickRateLimit = vi.hoisted(() => vi.fn());

vi.mock('@/lib/rate-limit', () => ({
  publicClickLimiter: {
    getStatus: mockPublicClickLimiterGetStatus,
    limit: mockPublicClickLimiterLimit,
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

vi.mock('@/lib/utils/ip-extraction', () => ({
  extractClientIP: vi.fn().mockReturnValue('127.0.0.1'),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([
            {
              id: '123e4567-e89b-12d3-a456-426614174000',
              isPublic: true,
            },
          ]),
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/db/schema', () => ({
  audienceMembers: {
    id: 'id',
    creatorProfileId: 'creator_profile_id',
    fingerprint: 'fingerprint',
    visits: 'visits',
    engagementScore: 'engagement_score',
    intentLevel: 'intent_level',
    deviceType: 'device_type',
    geoCity: 'geo_city',
    geoCountry: 'geo_country',
    spotifyConnected: 'spotify_connected',
    latestActions: 'latest_actions',
    lastSeenAt: 'last_seen_at',
    updatedAt: 'updated_at',
  },
  clickEvents: {
    creatorProfileId: 'creator_profile_id',
    linkId: 'link_id',
    linkType: 'link_type',
    ipAddress: 'ip_address',
    userAgent: 'user_agent',
    referrer: 'referrer',
    country: 'country',
    city: 'city',
    deviceType: 'device_type',
    os: 'os',
    browser: 'browser',
    isBot: 'is_bot',
    metadata: 'metadata',
    audienceMemberId: 'audience_member_id',
  },
  creatorProfiles: {
    id: 'id',
    isPublic: 'is_public',
  },
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: vi.fn().mockImplementation(async callback => {
    const insert = vi.fn().mockImplementation(() => ({
      values: vi.fn().mockImplementation(value => {
        capturedInsertValues.push(value);
        const base: any = Promise.resolve(undefined);
        base.onConflictDoNothing = vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: 'audience_member_1',
              visits: 0,
              engagementScore: 0,
              latestActions: [],
              geoCity: null,
              geoCountry: null,
              deviceType: 'unknown',
              spotifyConnected: false,
            },
          ]),
        });
        return base;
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
      insert,
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      }),
    });
  }),
}));

vi.mock('@/lib/analytics/tracking-rate-limit', () => ({
  checkClickRateLimit: mockCheckClickRateLimit,
  getRateLimitHeaders: vi.fn().mockReturnValue({}),
}));

vi.mock('@/lib/analytics/tracking-token', () => ({
  isTrackingTokenEnabled: vi.fn().mockReturnValue(false),
  validateTrackingToken: vi.fn().mockReturnValue({ valid: true }),
}));

vi.mock('@/lib/utils/pii-encryption', () => ({
  encryptIP: vi.fn().mockReturnValue('encrypted-ip'),
}));

vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: mockDetectBot,
  recordAnonymousBotMetric: mockRecordAnonymousBotMetric,
}));

vi.mock('@/lib/analytics/self-exclusion', () => ({
  shouldExcludeSelfByProfileId: mockShouldExcludeSelfByProfileId,
}));

const { POST } = await import('@/app/api/audience/click/route');

describe('POST /api/audience/click', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedInsertValues.length = 0;
    mockPublicClickLimiterGetStatus.mockReturnValue({
      blocked: false,
      retryAfterSeconds: 0,
      limit: 100,
      remaining: 100,
    });
    mockPublicClickLimiterLimit.mockResolvedValue({ success: true });
    mockCheckClickRateLimit.mockResolvedValue({ success: true });
    mockDetectBot.mockReturnValue({ isBot: false, shouldBlock: false });
    mockShouldExcludeSelfByProfileId.mockResolvedValue(false);
  });

  it('returns 429 when rate limited', async () => {
    mockPublicClickLimiterLimit.mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
    });
    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        linkId: '123e4567-e89b-12d3-a456-426614174001',
        linkType: 'social',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.error).toBe('Rate limit exceeded');
  });

  it('returns 503, not 429, when the IP rate-limit backend is unavailable', async () => {
    mockPublicClickLimiterLimit.mockResolvedValue({
      success: false,
      limit: 100,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
      reason: 'Public Click rate limiter is temporarily unavailable',
      unavailable: true,
      backend: 'unavailable',
    });
    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        linkId: '123e4567-e89b-12d3-a456-426614174001',
        linkType: 'social',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toBe('Click tracking is temporarily unavailable.');
    expect(data.reason).toBe(
      'Public Click rate limiter is temporarily unavailable'
    );
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    // No DB work when the durable backend is down.
    expect(mockDbSelect).not.toHaveBeenCalled();
  });

  it('returns 503, not 429, when the per-profile rate-limit backend is unavailable', async () => {
    mockPublicClickLimiterLimit.mockResolvedValue({ success: true });
    mockCheckClickRateLimit.mockResolvedValue({
      success: false,
      limit: 10_000,
      remaining: 0,
      reset: new Date(Date.now() + 60_000),
      reason:
        'Tracking Clicks (Creator) rate limiter is temporarily unavailable',
      unavailable: true,
      backend: 'unavailable',
    });
    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        linkId: '123e4567-e89b-12d3-a456-426614174001',
        linkType: 'social',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.error).toBe('Click tracking is temporarily unavailable.');
  });

  it('returns 400 when the request body is empty', async () => {
    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Invalid JSON');
  });

  it('returns 400 for invalid payload', async () => {
    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'invalid' }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Invalid click payload');
  });

  it('skips recording when the authenticated owner clicks their own profile', async () => {
    mockShouldExcludeSelfByProfileId.mockResolvedValueOnce(true);

    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        linkId: '123e4567-e89b-12d3-a456-426614174001',
        linkType: 'social',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({
      success: true,
      fingerprint: 'self-filtered',
    });
    expect(capturedInsertValues).toHaveLength(0);
  });

  it('records click for valid payload', async () => {
    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        linkId: '123e4567-e89b-12d3-a456-426614174001',
        linkType: 'social',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
  });

  it('filters bot click traffic before Redis and database work', async () => {
    mockDetectBot.mockReturnValue({ isBot: true, shouldBlock: false });

    const request = new NextRequest('http://localhost/api/audience/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: '123e4567-e89b-12d3-a456-426614174000',
        linkId: '123e4567-e89b-12d3-a456-426614174001',
        linkType: 'social',
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({ success: true, filtered: true });
    expect(mockPublicClickLimiterLimit).not.toHaveBeenCalled();
    expect(mockCheckClickRateLimit).not.toHaveBeenCalled();
    expect(mockRecordAnonymousBotMetric).toHaveBeenCalledWith(
      expect.objectContaining({ isBot: true }),
      'audience_click'
    );
    expect(mockDbSelect).not.toHaveBeenCalled();
    expect(capturedInsertValues).toHaveLength(0);
  });

  it.each(['social', 'listen'])('scopes %s to one artist', async linkType => {
    const setMember = vi.fn();
    const { withSystemIngestionSession } = await import(
      '@/lib/ingestion/session'
    );
    const profileId = '123e4567-e89b-12d3-a456-426614174000';
    const foreignId = '123e4567-e89b-12d3-a456-426614174099';
    const updateWheres: unknown[] = [];

    vi.mocked(withSystemIngestionSession).mockImplementationOnce(
      async callback => {
        const insert = vi.fn().mockImplementation(() => ({
          values: vi.fn().mockImplementation(value => {
            capturedInsertValues.push(value);
            const base = Promise.resolve(undefined) as Promise<undefined> & {
              onConflictDoNothing: ReturnType<typeof vi.fn>;
            };
            base.onConflictDoNothing = vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: 'local_member',
                  visits: 0,
                  engagementScore: 0,
                  latestActions: [],
                  geoCity: null,
                  geoCountry: null,
                  deviceType: 'unknown',
                  spotifyConnected: false,
                  tags: [],
                },
              ]),
            });
            return base;
          }),
        }));

        await callback({
          select: vi.fn().mockReturnValue({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockImplementation((clause: unknown) => ({
                limit: vi.fn().mockImplementation(async () => {
                  const text = clauseText(clause);
                  if (
                    text.includes(foreignId) &&
                    !text.includes('creator_profile_id')
                  ) {
                    return [
                      {
                        id: foreignId,
                        visits: 3,
                        engagementScore: 10,
                        latestActions: [],
                        geoCity: 'Austin',
                        geoCountry: 'US',
                        deviceType: 'mobile',
                        spotifyConnected: false,
                        tags: ['fan'],
                      },
                    ];
                  }
                  return [];
                }),
              })),
            }),
          }),
          insert,
          update: vi.fn().mockReturnValue({
            set: setMember.mockReturnValue({
              where: vi.fn().mockImplementation((clause: unknown) => {
                updateWheres.push(clause);
                return Promise.resolve(undefined);
              }),
            }),
          }),
        } as never);
      }
    );

    const response = await POST(
      new NextRequest('http://localhost/api/audience/click', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId,
          linkId: '123e4567-e89b-12d3-a456-426614174001',
          linkType,
          audienceMemberId: foreignId,
        }),
      })
    );

    expect(response.status).toBe(200);
    const updated = updateWheres.map(clauseText).join('\n');
    expect(updated).toContain('creator_profile_id');
    expect(updated).not.toContain(foreignId);
    expect(capturedInsertValues).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ audienceMemberId: foreignId }),
      ])
    );
    expect(setMember).toHaveBeenCalled();
    expect(setMember.mock.calls[0][0]).not.toHaveProperty('spotifyConnected');
  });
});

function clauseText(clause: unknown): string {
  const parts: string[] = [];
  const walk = (node: unknown, depth = 0) => {
    if (!node || depth > 8 || typeof node !== 'object') return;
    const record = node as {
      name?: unknown;
      value?: unknown;
      queryChunks?: unknown[];
    };
    if (typeof record.name === 'string') parts.push(record.name);
    if (typeof record.value === 'string') parts.push(record.value);
    if (Array.isArray(record.queryChunks)) {
      for (const chunk of record.queryChunks) walk(chunk, depth + 1);
    }
  };
  walk(clause);
  return parts.join(' ');
}
