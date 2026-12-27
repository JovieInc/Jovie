import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/track/route';
import { recordAudienceEvent } from '@/lib/audience/record-audience-event';
import { captureError } from '@/lib/error-tracking';
import { trackingClicksLimiter } from '@/lib/rate-limit';

const hoisted = vi.hoisted(() => {
  const detectBotMock = vi.fn().mockReturnValue({ isBot: false, reason: null });
  const selectLimitMock = vi.fn().mockResolvedValue([{ id: 'profile_123' }]);
  const selectWhereMock = vi.fn().mockReturnValue({
    limit: selectLimitMock,
  });
  const selectFromMock = vi.fn().mockReturnValue({
    where: selectWhereMock,
  });
  const selectMock = vi.fn().mockReturnValue({
    from: selectFromMock,
  });

  const updateError = new Error('social link update failed');
  const updateWhereMock = vi.fn().mockRejectedValue(updateError);
  const updateSetMock = vi.fn().mockReturnValue({
    where: updateWhereMock,
  });
  const updateMock = vi.fn().mockReturnValue({
    set: updateSetMock,
  });

  const clickValues = vi.fn().mockReturnValue({
    returning: vi.fn().mockResolvedValue([{ id: 'click_event_123' }]),
  });
  const withSystemIngestionSession = vi
    .fn()
    .mockImplementation(async callback =>
      callback({ insert: vi.fn().mockReturnValue({ values: clickValues }) })
    );

  return {
    clickValues,
    detectBotMock,
    selectMock,
    selectWhereMock,
    selectFromMock,
    selectLimitMock,
    updateMock,
    updateSetMock,
    updateWhereMock,
    updateError,
    withSystemIngestionSession,
    recordAudienceEvent: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/db', () => ({
  db: {
    select: hoisted.selectMock,
    update: hoisted.updateMock,
  },
}));

vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: hoisted.detectBotMock,
}));

vi.mock('@/lib/db/schema', () => ({
  creatorProfiles: { id: 'id', usernameNormalized: 'usernameNormalized' },
  socialLinks: { id: 'id', clicks: 'clicks' },
  audienceMembers: {},
  clickEvents: { id: 'id' },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn(),
  eq: vi.fn(),
  sql: vi.fn(),
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: hoisted.withSystemIngestionSession,
}));

vi.mock('@/lib/audience/record-audience-event', () => ({
  recordAudienceEvent: hoisted.recordAudienceEvent,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/utils/ip-extraction', () => ({
  extractClientIP: vi.fn().mockReturnValue('203.0.113.1'),
}));

vi.mock('../../../../app/api/audience/lib/audience-utils', () => ({
  createFingerprint: vi.fn().mockReturnValue('fingerprint'),
  deriveIntentLevel: vi.fn().mockReturnValue('medium'),
  getActionWeight: vi.fn().mockReturnValue(1),
  mergeAudienceTags: vi
    .fn()
    .mockImplementation(
      (
        existingTags: string[] | null | undefined,
        nextTags: string[] | null | undefined
      ) => [...(existingTags ?? []), ...(nextTags ?? [])]
    ),
  trimHistory: vi.fn().mockReturnValue([]),
}));

describe('POST /api/track', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 400 when the request body is empty', async () => {
    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request as unknown as NextRequest);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe('Invalid JSON');
  });

  it('returns 429 and skips the click insert when the per-creator click budget is exhausted', async () => {
    const limitSpy = vi
      .spyOn(trackingClicksLimiter, 'limit')
      .mockResolvedValue({
        success: false,
        limit: 10000,
        remaining: 0,
        reset: new Date(Date.now() + 60_000),
      });

    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'other',
        target: 'https://example.com',
      }),
    });

    const response = await POST(request as unknown as NextRequest);
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.reason).toBe('Creator rate limit exceeded');
    expect(limitSpy).toHaveBeenCalledWith('profile_123');
    expect(hoisted.withSystemIngestionSession).not.toHaveBeenCalled();

    limitSpy.mockRestore();
  });

  it('meters clicks by profile identity so distributed traffic cannot bypass the per-IP limit', async () => {
    const limitSpy = vi.spyOn(trackingClicksLimiter, 'limit');

    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'other',
        target: 'https://example.com',
      }),
    });

    const response = await POST(request as unknown as NextRequest);

    expect(response.status).toBe(200);
    expect(limitSpy).toHaveBeenCalledWith('profile_123');

    limitSpy.mockRestore();
  });

  it('waits for the social click counter before acknowledging the event', async () => {
    const updateStarted = Promise.withResolvers<void>();
    const updateFinished = Promise.withResolvers<void>();
    hoisted.updateWhereMock.mockImplementationOnce(() => {
      updateStarted.resolve();
      return updateFinished.promise;
    });

    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc={"essential":true,"analytics":false,"marketing":false}',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'social',
        target: 'https://example.com',
        linkId: 'link_abc123',
      }),
    });
    const acknowledged = vi.fn();
    const response = POST(request).then(result => {
      acknowledged();
      return result;
    });

    await updateStarted.promise;
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(acknowledged).not.toHaveBeenCalled();
    } finally {
      updateFinished.resolve();
    }
    expect((await response).status).toBe(200);
  });

  it('logs errors when social link click updates fail', async () => {
    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc={"essential":true,"analytics":false,"marketing":false}',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'social',
        target: 'https://example.com',
        linkId: 'link_abc123',
      }),
    });

    const response = await POST(request as unknown as NextRequest);

    expect(response.status).toBe(200);

    expect(captureError).toHaveBeenCalledWith(
      'Failed to update social link click count',
      hoisted.updateError,
      expect.objectContaining({
        route: '/api/track',
        creatorProfileId: 'profile_123',
        handle: 'artist123',
        linkId: 'link_abc123',
        linkType: 'social',
      })
    );
  });

  it.each([
    ['absent consent cookie', 'jv_cc_required=1'],
    ['invalid consent cookie', 'jv_cc_required=1; jv_cc=not-json'],
    [
      'pending advertising opt-out',
      'jv_cc_required=0; jv_tracking_consent=rejected',
    ],
    [
      'advertising opt-out with stale server consent',
      'jv_cc_required=0; jv_tracking_consent=rejected; jv_cc={"essential":true,"analytics":true,"marketing":true}',
    ],
  ])(
    'anonymizes clicks and skips audience members when consent is withheld: %s',
    async (_label, cookieHeader) => {
      const valuesMock = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'click_event_123' }]),
      });
      const insertMock = vi.fn().mockReturnValue({ values: valuesMock });
      hoisted.withSystemIngestionSession.mockImplementationOnce(
        async callback => callback({ insert: insertMock })
      );

      const request = new NextRequest('http://localhost/api/track', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          'x-vercel-ip-country': 'US',
        },
        body: JSON.stringify({
          handle: 'artist123',
          linkType: 'other',
          target: 'https://example.com',
        }),
      });

      const response = await POST(request as unknown as NextRequest);

      expect(response.status).toBe(200);
      expect(insertMock).toHaveBeenCalledTimes(1);
      expect(valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          ipAddress: '203.0.113.0',
          audienceMemberId: null,
        })
      );
      expect(recordAudienceEvent).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'ios'],
    ['Mozilla/5.0 (Linux; Android 15)', 'android'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 'macos'],
    ['Mozilla/5.0 (Windows NT 10.0)', 'windows'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['Unrecognized browser', null],
    [null, null],
  ])('stores the detected OS %s as %s', async (userAgent, expected) => {
    const values = hoisted.clickValues;
    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc_required=1',
        ...(userAgent ? { 'User-Agent': userAgent } : {}),
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'other',
        target: 'https://example.com',
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ os: expected })
    );
  });

  it('uses server geo headers when the consent-required cookie is tampered off', async () => {
    const valuesMock = hoisted.clickValues;
    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc_required=0',
        'x-vercel-ip-country': 'DE',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'other',
        target: 'https://example.com',
      }),
    });

    const response = await POST(request as unknown as NextRequest);

    expect(response.status).toBe(200);
    expect(valuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ipAddress: '203.0.113.0',
        audienceMemberId: null,
      })
    );
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it.each(['other', 'listen'])('labels %s without linking', async linkType => {
    const setMember = vi.fn();
    hoisted.withSystemIngestionSession.mockImplementationOnce(async callback =>
      callback({
        insert: vi
          .fn()
          .mockReturnValueOnce({
            values: vi.fn().mockReturnValue({
              onConflictDoNothing: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: 'audience_member_123',
                    visits: 0,
                    engagementScore: 0,
                    latestActions: [],
                    geoCity: null,
                    geoCountry: null,
                    deviceType: 'mobile',
                    spotifyConnected: false,
                    attributionSource: null,
                    tags: [],
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([{ id: 'click_event_123' }]),
            }),
          }),
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          set: setMember.mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        }),
      })
    );

    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc={"essential":true,"analytics":true,"marketing":true}',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType,
        target: 'https://example.com',
        source: 'qr',
      }),
    });

    const response = await POST(request as unknown as NextRequest);

    expect(response.status).toBe(200);
    expect(recordAudienceEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        sourceLabel: 'QR Code',
      })
    );
    expect(setMember).toHaveBeenCalled();
    expect(setMember.mock.calls[0][0]).not.toHaveProperty('spotifyConnected');
  });

  it('still records the click when audience member enrichment fails', async () => {
    const upsertError = new Error('audience upsert failed');
    const upsertInsertMock = vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoNothing: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(upsertError),
        }),
      }),
    });
    const clickValuesMock = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'click_event_123' }]),
    });
    const clickInsertMock = vi.fn().mockReturnValue({
      values: clickValuesMock,
    });

    hoisted.withSystemIngestionSession
      .mockImplementationOnce(async callback =>
        callback({
          insert: upsertInsertMock,
        })
      )
      .mockImplementationOnce(async callback =>
        callback({
          insert: clickInsertMock,
        })
      );

    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc={"essential":true,"analytics":true,"marketing":true}',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'other',
        target: 'https://example.com',
        source: 'profile',
      }),
    });

    const response = await POST(request as unknown as NextRequest);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.id).toBe('click_event_123');
    expect(clickValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        audienceMemberId: null,
      })
    );
    expect(captureError).toHaveBeenCalledWith(
      'Track audience member upsert failed',
      upsertError,
      expect.objectContaining({
        route: '/api/track',
        creatorProfileId: 'profile_123',
        handle: 'artist123',
        linkType: 'other',
      })
    );
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it('stores one anonymous track tap with its path and tags, excluding access keys', async () => {
    const values = hoisted.clickValues;
    const utmParams = {
      utm_source: 'instagram',
      utm_medium: 'story',
      utm_id: '42',
    };
    const context = {
      contentType: 'track',
      contentId: 'song-id',
      smartLinkSlug: 'song',
      smartLinkPath: '/artist/album/song',
      provider: 'spotify',
    };
    const response = await POST(
      new NextRequest('https://jov.ie/api/track', {
        method: 'POST',
        headers: {
          Cookie:
            'jv_cc={"essential":true,"analytics":false,"marketing":false}',
          referer: 'https://example.com/post?key=private-fixture',
        },
        body: JSON.stringify({
          handle: 'artist123',
          linkType: 'listen',
          target: 'spotify',
          source: 'link',
          context: {
            ...context,
            smartLinkPath: context.smartLinkPath + '?key=private-fixture',
          },
          utmParams: { ...utmParams, key: 'private-fixture' },
        }),
      })
    );
    expect(response.status).toBe(200);
    expect(values).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        audienceMemberId: null,
        linkType: 'listen',
        metadata: { ...context, utmParams, source: 'link', target: 'spotify' },
      })
    );
    expect(JSON.stringify(values.mock.calls)).not.toContain('private-fixture');
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it('skips bot and preview Listen requests before writing any events', async () => {
    hoisted.detectBotMock.mockReturnValueOnce({
      isBot: true,
      reason: 'Meta crawler',
    });
    const response = await POST(
      new NextRequest('https://jov.ie/api/track', {
        method: 'POST',
        body: JSON.stringify({
          handle: 'artist123',
          linkType: 'listen',
          target: 'spotify',
          context: { contentType: 'release', contentId: 'release-1' },
        }),
      })
    );
    expect(response.ok).toBe(true);
    expect(hoisted.withSystemIngestionSession).not.toHaveBeenCalled();
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it('decodes percent-encoded x-vercel-ip-city before storing click events', async () => {
    const clickValuesMock = hoisted.clickValues;
    const request = new NextRequest('http://localhost/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'jv_cc={"essential":true,"analytics":false,"marketing":false}',
        'x-vercel-ip-city': 'Los%20Angeles',
        'x-vercel-ip-country': 'US',
      },
      body: JSON.stringify({
        handle: 'artist123',
        linkType: 'listen',
        target: 'https://open.spotify.com/artist/example',
      }),
    });

    const response = await POST(request as unknown as NextRequest);
    expect(response.status).toBe(200);

    expect(clickValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        city: 'Los Angeles',
      })
    );
  });
});
