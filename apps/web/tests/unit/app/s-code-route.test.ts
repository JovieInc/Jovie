import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/s/[code]/route';
import { BASE_URL } from '@/constants/domains';
import { recordAudienceEvent } from '@/lib/audience/record-audience-event';
import { publicClickLimiter } from '@/lib/rate-limit';
import { detectBot, recordAnonymousBotMetric } from '@/lib/utils/bot-detection';

const mocks = vi.hoisted(() => {
  const sourceLink = {
    id: 'source_link_123',
    creatorProfileId: 'profile_123',
    code: 'abc123',
    name: 'QR Campaign',
    sourceType: 'qr',
    destinationKind: 'profile',
    destinationId: 'profile_123',
    destinationUrl: 'https://example.com/profile',
    utmParams: {},
    metadata: {},
    archivedAt: null,
  };

  const selectLimitMock = vi.fn().mockResolvedValue([sourceLink]);
  const selectWhereMock = vi.fn().mockReturnValue({ limit: selectLimitMock });
  const selectFromMock = vi.fn().mockReturnValue({ where: selectWhereMock });
  const selectMock = vi.fn().mockReturnValue({ from: selectFromMock });

  const txUpdateWhereMock = vi.fn().mockResolvedValue(undefined);
  const txUpdateSetMock = vi.fn().mockReturnValue({ where: txUpdateWhereMock });
  const txUpdateMock = vi.fn().mockReturnValue({ set: txUpdateSetMock });

  const txInsertReturningMock = vi.fn().mockResolvedValue([
    {
      id: 'audience_member_123',
      tags: [],
      visits: 1,
      engagementScore: 1,
    },
  ]);
  const txInsertOnConflictMock = vi.fn().mockReturnValue({
    returning: txInsertReturningMock,
  });
  const txInsertValuesMock = vi.fn().mockReturnValue({
    onConflictDoNothing: txInsertOnConflictMock,
  });
  const txInsertMock = vi.fn().mockReturnValue({ values: txInsertValuesMock });

  const withSystemIngestionSession = vi
    .fn()
    .mockImplementation(async callback =>
      callback({
        update: txUpdateMock,
        insert: txInsertMock,
      })
    );

  const afterTasks: Promise<unknown>[] = [];

  return {
    afterTasks,
    selectMock,
    selectLimitMock,
    sourceLink,
    txInsertMock,
    withSystemIngestionSession,
    recordAudienceEvent: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: (task: () => unknown) => {
    mocks.afterTasks.push(Promise.resolve().then(task));
    return true;
  },
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mocks.selectMock,
  },
}));

vi.mock('@/lib/db/schema/analytics', () => ({
  audienceMembers: {
    id: 'id',
    creatorProfileId: 'creatorProfileId',
    fingerprint: 'fingerprint',
    tags: 'tags',
    visits: 'visits',
    engagementScore: 'engagementScore',
  },
  audienceSourceLinks: {
    id: 'id',
    code: 'code',
    scanCount: 'scanCount',
  },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn(),
  eq: vi.fn(),
  sql: vi.fn().mockReturnValue('sql'),
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: mocks.withSystemIngestionSession,
}));

vi.mock('@/lib/audience/record-audience-event', () => ({
  recordAudienceEvent: mocks.recordAudienceEvent,
}));

vi.mock('@/app/api/audience/lib/audience-utils', () => ({
  createFingerprint: vi.fn().mockReturnValue('fingerprint'),
  mergeAudienceTags: vi
    .fn()
    .mockImplementation((existing, next) => [
      ...(existing ?? []),
      ...(next ?? []),
    ]),
}));

vi.mock('@/lib/rate-limit', () => ({
  publicClickLimiter: {
    limit: vi.fn().mockResolvedValue({ success: true }),
  },
}));

vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: vi.fn().mockReturnValue({ isBot: false }),
  recordAnonymousBotMetric: vi.fn(),
}));

vi.mock('@/lib/utils/ip-extraction', () => ({
  extractClientIP: vi.fn().mockReturnValue('203.0.113.1'),
}));

vi.mock('@/lib/utils/url-validation', () => ({
  validateSocialLinkUrl: vi.fn().mockReturnValue({ valid: true }),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn().mockResolvedValue(undefined),
}));

async function callRoute(...args: Parameters<typeof GET>) {
  const response = await GET(...args);
  await Promise.all(mocks.afterTasks.splice(0));
  return response;
}

describe('GET /s/[code]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sourceLink.sourceType = 'qr';
    mocks.selectLimitMock.mockResolvedValue([mocks.sourceLink]);
  });

  it('carries the link code to our own song page, and nowhere else', async () => {
    const open = async (link: Record<string, unknown>) => {
      mocks.selectLimitMock.mockResolvedValue([
        { ...mocks.sourceLink, ...link },
      ]);
      const response = await callRoute(
        new NextRequest('http://localhost/s/abc123'),
        { params: Promise.resolve({ code: 'abc123' }) }
      );
      return new URL(response.headers.get('location') ?? '');
    };
    const song = `${BASE_URL}/tim/the-deep-end`;

    const reply = await open({
      sourceType: 'comment_reply',
      destinationUrl: song,
    });
    expect(reply.pathname).toBe('/tim/the-deep-end');
    expect(reply.searchParams.get('via')).toBe('abc123');
    expect(reply.searchParams.get('noredirect')).toBe('1');

    const poster = await open({ sourceType: 'qr', destinationUrl: song });
    expect(poster.searchParams.get('via')).toBe('abc123');
    expect(poster.searchParams.has('noredirect')).toBe(false);

    const outside = await open({
      sourceType: 'comment_reply',
      destinationUrl: 'https://example.com/profile',
    });
    expect(outside.search).toBe('');
  });

  it('redirects known bots without Redis or database mutations', async () => {
    vi.mocked(detectBot).mockReturnValueOnce({
      isBot: true,
      reason: 'known_crawler',
    });

    const response = await callRoute(
      new NextRequest('http://localhost/s/abc123'),
      {
        params: Promise.resolve({ code: 'abc123' }),
      }
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://example.com/profile'
    );
    expect(recordAnonymousBotMetric).toHaveBeenCalledWith(
      expect.objectContaining({ isBot: true }),
      'redirect'
    );
    expect(publicClickLimiter.limit).not.toHaveBeenCalled();
    expect(mocks.withSystemIngestionSession).not.toHaveBeenCalled();
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it.each([
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/21F90 Instagram 340.0.0.20.100',
    'WhatsApp/2.24.19 iOS/18.0',
    'Mozilla/5.0 [FBAN/FBIOS;FBAV/480.0]',
  ])(
    'records Meta in-app browser fans as real visitors: %s',
    async userAgent => {
      vi.mocked(detectBot).mockReturnValueOnce({
        isBot: true,
        isMeta: true,
        reason: 'Meta crawler detected',
        shouldBlock: false,
        userAgent,
      });

      const response = await callRoute(
        new NextRequest('http://localhost/s/abc123', {
          headers: { 'x-vercel-ip-country': 'JP' },
        }),
        {
          params: Promise.resolve({ code: 'abc123' }),
        }
      );

      expect(response.status).toBe(302);
      expect(recordAnonymousBotMetric).not.toHaveBeenCalled();
      expect(publicClickLimiter.limit).toHaveBeenCalled();
      expect(recordAudienceEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ eventType: 'source_scanned' })
      );
    }
  );

  it('still skips analytics for the Facebook link-preview crawler', async () => {
    vi.mocked(detectBot).mockReturnValueOnce({
      isBot: true,
      isMeta: true,
      reason: 'Meta crawler detected',
      shouldBlock: false,
      userAgent: 'facebookexternalhit/1.1',
    });

    const response = await callRoute(
      new NextRequest('http://localhost/s/abc123'),
      {
        params: Promise.resolve({ code: 'abc123' }),
      }
    );

    expect(response.status).toBe(302);
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it('flushes the 302 before analytics finish (redirect latency budget)', async () => {
    let releaseAnalytics: () => void = () => undefined;
    let markAnalyticsStarted: () => void = () => undefined;
    const analyticsStarted = new Promise<void>(resolve => {
      markAnalyticsStarted = resolve;
    });
    mocks.withSystemIngestionSession.mockImplementationOnce(() => {
      markAnalyticsStarted();
      return new Promise<void>(resolve => {
        releaseAnalytics = resolve;
      });
    });

    const response = await GET(new NextRequest('http://localhost/s/abc123'), {
      params: Promise.resolve({ code: 'abc123' }),
    });

    // The route resolved while the analytics transaction is still pending.
    expect(response.status).toBe(302);
    await analyticsStarted;
    expect(recordAudienceEvent).not.toHaveBeenCalled();
    releaseAnalytics();
    await Promise.all(mocks.afterTasks.splice(0));
  });

  it('flushes the 302 before the rate limiter resolves (redirect latency budget)', async () => {
    let releaseLimit: (result: {
      success: boolean;
      limit: number;
      remaining: number;
      reset: Date;
    }) => void = () => undefined;
    vi.mocked(publicClickLimiter.limit).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          releaseLimit = resolve;
        })
    );

    const response = await GET(
      new NextRequest('http://localhost/s/abc123', {
        headers: { 'x-vercel-ip-country': 'US' },
      }),
      {
        params: Promise.resolve({ code: 'abc123' }),
      }
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://example.com/profile'
    );
    expect(mocks.withSystemIngestionSession).not.toHaveBeenCalled();

    releaseLimit({
      success: true,
      limit: 60,
      remaining: 59,
      reset: new Date(Date.now() + 60_000),
    });
    await Promise.all(mocks.afterTasks.splice(0));
    expect(mocks.withSystemIngestionSession).toHaveBeenCalled();
  });

  it('treats partial consent cookies as malformed through the shared parser', async () => {
    const request = new NextRequest('http://localhost/s/abc123', {
      headers: {
        Cookie: 'jv_cc={"marketing":false}',
        'x-vercel-ip-country': 'JP',
      },
    });

    const response = await callRoute(request, {
      params: Promise.resolve({ code: 'abc123' }),
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://example.com/profile'
    );
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1);
    expect(recordAudienceEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        audienceMemberId: 'audience_member_123',
        eventType: 'source_scanned',
      })
    );
  });

  it('classifies Wallet profile pass scans separately from short links', async () => {
    mocks.sourceLink.sourceType = 'wallet_pass';

    const request = new NextRequest('http://localhost/s/abc123', {
      headers: { 'x-vercel-ip-country': 'JP' },
    });

    const response = await callRoute(request, {
      params: Promise.resolve({ code: 'abc123' }),
    });

    expect(response.status).toBe(302);
    expect(recordAudienceEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: 'source_scanned',
        sourceKind: 'wallet_pass',
      })
    );
  });

  it('skips audience recording when the geo signal is missing (fail closed)', async () => {
    const request = new NextRequest('http://localhost/s/abc123');
    const response = await GET(request, {
      params: Promise.resolve({ code: 'abc123' }),
    });
    expect(response.status).toBe(302);
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['absent consent cookie', 'jv_cc_required=1'],
    ['malformed consent cookie', 'jv_cc_required=1; jv_cc=not-json'],
    [
      'pending advertising opt-out',
      'jv_cc_required=0; jv_tracking_consent=rejected',
    ],
    [
      'advertising opt-out with stale server consent',
      'jv_cc_required=0; jv_tracking_consent=rejected; jv_cc={"essential":true,"analytics":true,"marketing":true}',
    ],
  ])(
    'skips audience recording when consent is withheld: %s',
    async (_caseName, cookieHeader) => {
      const request = new NextRequest('http://localhost/s/abc123', {
        headers: {
          Cookie: cookieHeader,
          'x-vercel-ip-country': 'US',
        },
      });

      const response = await callRoute(request, {
        params: Promise.resolve({ code: 'abc123' }),
      });

      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(
        'https://example.com/profile'
      );
      expect(mocks.txInsertMock).not.toHaveBeenCalled();
      expect(recordAudienceEvent).not.toHaveBeenCalled();
    }
  );

  it('uses server geo headers when the consent-required cookie is tampered off', async () => {
    const request = new NextRequest('http://localhost/s/abc123', {
      headers: {
        Cookie: 'jv_cc_required=0',
        'x-vercel-ip-country': 'DE',
      },
    });

    const response = await callRoute(request, {
      params: Promise.resolve({ code: 'abc123' }),
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://example.com/profile'
    );
    expect(mocks.txInsertMock).not.toHaveBeenCalled();
    expect(recordAudienceEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['records', '0', true],
    ['skips', '1', false],
  ] as const)(
    '%s audience recording for a US/CA visitor with Sec-GPC: %s',
    async (_verb, secGpc, recorded) => {
      const request = new NextRequest('http://localhost/s/abc123', {
        headers: {
          'Sec-GPC': secGpc,
          'x-vercel-ip-country': 'US',
          'x-vercel-ip-country-region': 'CA',
        },
      });

      const response = await callRoute(request, {
        params: Promise.resolve({ code: 'abc123' }),
      });

      expect(response.status).toBe(302);
      expect(recordAudienceEvent).toHaveBeenCalledTimes(recorded ? 1 : 0);
      expect(mocks.txInsertMock).toHaveBeenCalledTimes(recorded ? 1 : 0);
    }
  );
});
