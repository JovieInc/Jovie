import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  flag: vi.fn(() => true),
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
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('@/lib/flags/code-flags', () => ({
  isCodeFlagEnabled: mocks.flag,
}));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkByCode: mocks.find,
  recordSmartLinkClick: mocks.click,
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
};

describe('/l/[code] reader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.flag.mockReturnValue(true);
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
  });

  it('404s while the flag is off or the code is invalid', async () => {
    const page = await import('./page');
    mocks.flag.mockReturnValue(false);
    await expect(
      page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).rejects.toThrow('NOT_FOUND');

    mocks.flag.mockReturnValue(true);
    await expect(
      page.default({ params: Promise.resolve({ code: 'BAD' }) })
    ).rejects.toThrow('NOT_FOUND');
  });

  it('renders the release landing and records a human click', async () => {
    const page = await import('./page');
    const rendered = await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    });
    expect(mocks.click).toHaveBeenCalledWith('abcd2345');
    expect(mocks.track).toHaveBeenCalledWith(
      'smart_link_clicked',
      expect.objectContaining({ smartLinkCode: 'abcd2345', unclaimed: true })
    );
    const element = rendered as {
      props?: { release?: { title?: string }; artist?: { name?: string } };
    };
    expect(element.props).toMatchObject({
      release: { title: 'Creep' },
      artist: { name: 'Radiohead' },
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
    mocks.flag.mockReturnValueOnce(false);
    await expect(
      page.generateMetadata({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).resolves.toEqual({});
  });
});
