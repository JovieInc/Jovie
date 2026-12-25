import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  click: vi.fn(),
  headers: vi.fn(async () => new Headers({ 'x-forwarded-for': '192.0.2.10' })),
  detectBot: vi.fn(() => ({
    isBot: false,
    isMeta: false,
    reason: 'none',
    shouldBlock: false,
    userAgent: 'vitest',
  })),
  limit: vi.fn(async () => ({ success: true })),
  allow: vi.fn((result: unknown) => result),
  track: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  landing: vi.fn((props: unknown) => props),
  after: vi.fn(),
  loadProfiles: vi.fn(async () => new Map()),
}));

vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  loadCreditProfiles: mocks.loadProfiles,
  scheduleSmartLinkArtistCredits: mocks.after,
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkByCode: mocks.find,
  findSmartLinkPageByCode: mocks.find,
  recordSmartLinkArrival: mocks.click,
}));
vi.mock('@/lib/utils/bot-detection', () => ({ detectBot: mocks.detectBot }));
vi.mock('@/lib/rate-limit', () => ({
  allowIfRateLimitBackendDegraded: mocks.allow,
  publicClickLimiter: { limit: mocks.limit },
}));
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: mocks.track,
}));
vi.mock('@/app/r/[slug]/ReleaseLandingPage', () => ({
  ReleaseLandingPage: mocks.landing,
}));

const LINK = {
  code: 'abcd2345',
  query: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
  kind: 'track' as const,
  title: 'Creep',
  artistName: 'Radiohead',
  artworkUrl: null,
  providers: [
    {
      key: 'spotify',
      label: 'Spotify',
      url: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
    },
  ],
  isrc: 'GBAYE9200070',
  upc: null,
  providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
  createdByUserId: null,
  artistCredits: null as
    | { readonly name: string; readonly spotifyId: string }[]
    | null,
  artistCreditsCheckedAt: null as Date | null,
};

const RADIOHEAD = '4Z8W4fKeB5YxbusRsdQVPb';
const GUEST = '1Xyo4u8uXC1ZmMpatF05PJ';

describe('/l/[code] reader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.find.mockResolvedValue(LINK);
    mocks.detectBot.mockReturnValue({
      isBot: false,
      isMeta: false,
      reason: 'none',
      shouldBlock: false,
      userAgent: 'vitest',
    });
    mocks.allow.mockImplementation((result: unknown) => result);
    mocks.limit.mockResolvedValue({ success: true });
    mocks.loadProfiles.mockResolvedValue(new Map());
  });

  it('404s for an invalid or unknown code without a store read on bad input', async () => {
    const page = await import('./page');
    await expect(
      page.default({ params: Promise.resolve({ code: 'BAD' }) })
    ).rejects.toThrow('NOT_FOUND');
    expect(mocks.find).not.toHaveBeenCalled();

    mocks.find.mockResolvedValueOnce(null);
    await expect(
      page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).rejects.toThrow('NOT_FOUND');
  });

  it('404s a stored link with no providers before click accounting', async () => {
    mocks.find.mockResolvedValueOnce({ ...LINK, providers: [] });
    const page = await import('./page');

    await expect(
      page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).rejects.toThrow('NOT_FOUND');
    expect(mocks.click).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('renders the release landing and records only a human view', async () => {
    const page = await import('./page');
    mocks.track.mockResolvedValue({ ok: true, eventId: 'view-1' });
    const rendered = await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    });
    expect(mocks.click).toHaveBeenCalledWith('abcd2345');
    expect(mocks.track).toHaveBeenCalledExactlyOnceWith('smart_link_viewed', {
      code: 'abcd2345',
    });
    const element = rendered as {
      props?: { release?: { title?: string }; artist?: { name?: string } };
    };
    expect(element.props).toMatchObject({
      release: { title: 'Creep' },
      artist: { name: 'Radiohead' },
      tracking: { smartLinkViewId: 'view-1' },
    });
  });

  it('skips click accounting for crawlers', async () => {
    mocks.detectBot.mockReturnValue({
      isBot: true,
      isMeta: false,
      reason: 'Known crawler detected',
      shouldBlock: false,
      userAgent: 'Googlebot',
    });
    const page = await import('./page');
    await page.default({ params: Promise.resolve({ code: 'abcd2345' }) });
    expect(mocks.click).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('builds metadata for known links only', async () => {
    const page = await import('./page');
    await expect(
      page.generateMetadata({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).resolves.toMatchObject({
      title: expect.stringMatching(/Creep|Radiohead|Jovie/i),
    });
    mocks.find.mockResolvedValueOnce(null);
    await expect(
      page.generateMetadata({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).resolves.toEqual({});
    await expect(
      page.generateMetadata({ params: Promise.resolve({ code: 'BAD' }) })
    ).resolves.toEqual({});
  });

  it('schedules artist credits on first view and keeps the name as plain text', async () => {
    const page = await import('./page');
    const rendered = (await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    })) as { props: Record<string, unknown> };
    expect(mocks.after).toHaveBeenCalledTimes(1);
    expect(rendered.props).toMatchObject({
      artist: { name: 'Radiohead', handle: null },
      claimBanner: null,
    });
  });

  it('links every credited artist that has a public profile', async () => {
    mocks.find.mockResolvedValue({
      ...LINK,
      artistCredits: [
        { name: 'Radiohead', spotifyId: RADIOHEAD },
        { name: 'Guest', spotifyId: GUEST },
      ],
      artistCreditsCheckedAt: new Date(),
    });
    mocks.loadProfiles.mockResolvedValue(
      new Map([
        [RADIOHEAD, { profileId: 'p1', handle: 'radiohead', isClaimed: false }],
        [GUEST, { profileId: 'p2', handle: 'guest', isClaimed: true }],
      ])
    );
    const page = await import('./page');
    const rendered = (await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    })) as { props: Record<string, unknown> };
    expect(mocks.after).not.toHaveBeenCalled();
    expect(rendered.props).toMatchObject({
      artist: { name: 'Radiohead', handle: 'radiohead' },
      primaryArtists: [
        { name: 'Radiohead', handle: 'radiohead' },
        { name: 'Guest', handle: 'guest' },
      ],
      claimBanner: {
        profileId: 'p1',
        username: 'radiohead',
        claimHref: '/l/abcd2345/claim',
      },
    });
  });

  it('still renders the link when the profile lookup fails', async () => {
    mocks.loadProfiles.mockRejectedValue(new Error('db down'));
    const page = await import('./page');
    const rendered = (await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    })) as { props: Record<string, unknown> };
    expect(rendered.props).toMatchObject({
      artist: { name: 'Radiohead', handle: null },
    });
  });
});
