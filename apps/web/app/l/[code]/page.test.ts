import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL } from '@/constants/app';
import { rememberLinkCreator } from '@/lib/smart-link-mvp/creator-cookie';
import * as page from './page';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  canonical: vi.fn(),
  creator: vi.fn(),
  content: vi.fn(),
  recording: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error('redirect ' + url);
  }),
  click: vi.fn(),
  headers: vi.fn(
    async () =>
      new Headers({
        'x-forwarded-for': '192.0.2.10',
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
      })
  ),
  limit: vi.fn(async () => ({ success: true })),
  allow: vi.fn((result: unknown) => result),
  track: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  after: vi.fn(),
  loadProfiles: vi.fn(async () => new Map()),
}));

vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  loadCreditProfiles: mocks.loadProfiles,
  scheduleSmartLinkArtistCredits: mocks.after,
}));

vi.mock('@/lib/smart-link-mvp/canonical', () => ({
  findCanonical: mocks.canonical,
}));
vi.mock('@/app/[username]/[slug]/_lib/data', () => ({
  getCreatorByUsername: mocks.creator,
  getContentBySlug: mocks.content,
  getTrackBySlugInRelease: mocks.recording,
}));
vi.mock('next/navigation', () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));
vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkByCode: mocks.find,
  findSmartLinkPageByCode: mocks.find,
  recordSmartLinkArrival: mocks.click,
}));
vi.mock('@/lib/rate-limit', () => ({
  allowIfRateLimitBackendDegraded: mocks.allow,
  publicClickLimiter: { limit: mocks.limit },
}));
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: mocks.track,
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
    mocks.allow.mockImplementation((result: unknown) => result);
    mocks.limit.mockResolvedValue({ success: true });
    mocks.loadProfiles.mockResolvedValue(new Map());
  });

  it('404s for an invalid or unknown code without a store read on bad input', async () => {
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

    await expect(
      page.default({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).rejects.toThrow('NOT_FOUND');
    expect(mocks.click).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();

    // A link taken down names no song or artist in its metadata either.
    mocks.find.mockResolvedValueOnce({ ...LINK, providers: [] });
    await expect(
      page.generateMetadata({ params: Promise.resolve({ code: 'abcd2345' }) })
    ).resolves.toEqual({});
  });

  it('renders the release landing and records only a human view', async () => {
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
    mocks.headers.mockResolvedValueOnce(
      new Headers({ 'user-agent': 'Googlebot/2.1' })
    );
    await page.default({ params: Promise.resolve({ code: 'abcd2345' }) });
    expect(mocks.click).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('builds metadata for known links only', async () => {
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
      claimMenuHref: '/l/abcd2345/claim',
      claimBanner: null,
    });
  });

  it('only shows the dismissible banner on the creating device for this link', async ({
    onTestFinished,
  }) => {
    mocks.find.mockResolvedValue({
      ...LINK,
      artistCredits: [
        { name: 'Radiohead', spotifyId: RADIOHEAD },
        { name: 'Guest', spotifyId: GUEST },
      ],
    });
    mocks.loadProfiles.mockResolvedValue(
      new Map([
        [RADIOHEAD, { profileId: 'p1', handle: 'radiohead', isClaimed: false }],
      ])
    );
    const started = Date.UTC(2026, 0, 1);
    vi.useFakeTimers({ now: started, toFake: ['Date'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const created = NextResponse.json({});
    rememberLinkCreator(created, LINK.code);
    const marker = created.cookies.get('jovie_link_creator');
    const lifetime = 90 * 24 * 60 * 60;
    expect(marker?.maxAge).toBe(lifetime);
    const proof = marker?.value;
    const cookie = `jovie_link_creator=${proof}`;
    const visit = async (code: string, value: string) => {
      mocks.headers.mockResolvedValueOnce(
        new Headers({ 'x-forwarded-for': '192.0.2.10', cookie: value })
      );
      return (await page.default({ params: Promise.resolve({ code }) })).props;
    };
    expect(await visit(LINK.code, cookie)).toMatchObject({
      claimMenuHref: '/l/abcd2345/claim',
      claimBanner: {
        linkCode: LINK.code,
        claimHref: '/l/abcd2345/claim',
      },
    });
    expect((await visit('abcd2346', cookie)).claimBanner).toBeNull();
    expect((await visit(LINK.code, cookie + 'a')).claimBanner).toBeNull();
    const changed = cookie.slice(0, -1) + (cookie.endsWith('a') ? 'b' : 'a');
    expect((await visit(LINK.code, changed)).claimBanner).toBeNull();
    const expires = started + lifetime * 1000;
    vi.setSystemTime(expires - 1);
    expect((await visit(LINK.code, cookie)).claimBanner).not.toBeNull();
    vi.setSystemTime(expires);
    expect((await visit(LINK.code, cookie)).claimBanner).toBeNull();
    vi.setSystemTime(expires + 86400000);
    expect((await visit(LINK.code, cookie)).claimBanner).toBeNull();
    vi.setSystemTime(started);
    expect(await visit(LINK.code, '')).toMatchObject({
      claimBanner: null,
      claimMenuHref: '/l/abcd2345/claim',
    });
    // No artist profile yet: the maker still gets a way to claim.
    mocks.loadProfiles.mockResolvedValue(new Map());
    expect((await visit(LINK.code, cookie)).claimBanner).toEqual({
      linkCode: LINK.code,
      claimHref: '/l/abcd2345/claim',
    });
    mocks.loadProfiles.mockResolvedValue(
      new Map([
        [RADIOHEAD, { profileId: 'p1', handle: 'radiohead', isClaimed: true }],
      ])
    );
    expect((await visit(LINK.code, cookie)).claimBanner).toBeNull();
  });

  it.each([false, true])(
    'hands off only an exact verified credit (shared %s)',
    async shared => {
      const guest = { name: 'Guest', spotifyId: GUEST };
      mocks.find.mockResolvedValue({
        ...LINK,
        artistCredits: shared
          ? [{ name: 'Radiohead', spotifyId: RADIOHEAD }, guest]
          : [guest],
      });
      const profile = {
        profileId: 'p2',
        handle: 'guest',
        isClaimed: true,
        verified: true,
      };
      mocks.loadProfiles.mockResolvedValue(new Map([[GUEST, profile]]));
      mocks.track.mockResolvedValue({ ok: true, eventId: 'view-1' });
      mocks.creator.mockResolvedValue({ id: 'p2', isClaimed: true });
      mocks.content.mockResolvedValue({ type: 'release', id: 'release' });
      mocks.recording.mockResolvedValue({ id: 'recording' });
      mocks.canonical.mockImplementation(async (identity, reader) => {
        expect(identity.isrc).toBe(LINK.isrc);
        expect(
          await reader({
            username: 'radiohead',
            slug: 'creep',
            trackSlug: null,
          })
        ).toBeNull();
        const route = { username: 'guest', slug: 'album', trackSlug: 'creep' };
        if (!(await reader(route))) return null;
        return { pageUrl: new URL('/guest/album/creep', BASE_URL).href };
      });
      const request = {
        params: Promise.resolve({ code: LINK.code }),
        searchParams: Promise.resolve({
          utm_source: 'instagram',
          key: 'private',
        }),
      };
      await expect(page.default(request)).rejects.toThrow(
        'redirect /guest/album/creep?utm_source=instagram#link-view=view-1'
      );
      expect(mocks.creator).toHaveBeenCalledExactlyOnceWith('guest');
      expect(mocks.content).toHaveBeenCalledExactlyOnceWith('p2', 'album');
      expect(mocks.recording).toHaveBeenCalledExactlyOnceWith(
        'release',
        'creep'
      );
      expect(mocks.click).toHaveBeenCalledExactlyOnceWith(LINK.code);
      // A transferred handle alone cannot inherit the previous artist's link.
      mocks.creator.mockResolvedValueOnce({ id: 'other', isClaimed: true });
      await page.default(request);
      expect(mocks.redirect).toHaveBeenCalledTimes(1);
      expect(mocks.content).toHaveBeenCalledTimes(1);
    }
  );

  it('keeps the original page when verification or the public release is missing', async () => {
    const request = { params: Promise.resolve({ code: LINK.code }) };
    mocks.find.mockResolvedValue({
      ...LINK,
      artistCredits: [{ name: 'Guest', spotifyId: GUEST }],
    });
    const profile = {
      profileId: 'p2',
      handle: 'guest',
      isClaimed: true,
      verified: false,
    };
    mocks.loadProfiles.mockResolvedValue(new Map([[GUEST, profile]]));
    await page.default(request);
    expect(mocks.canonical).not.toHaveBeenCalled();
    profile.verified = true;
    mocks.canonical
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ pageUrl: 'https://example.com/guest/track' });
    for (let i = 0; i < 3; i++) await page.default(request);
    expect(mocks.canonical).toHaveBeenCalledTimes(3);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('still renders the link when the profile lookup fails', async () => {
    mocks.loadProfiles.mockRejectedValue(new Error('db down'));
    const rendered = (await page.default({
      params: Promise.resolve({ code: 'abcd2345' }),
    })) as { props: Record<string, unknown> };
    expect(rendered.props).toMatchObject({
      artist: { name: 'Radiohead', handle: null },
    });
  });
});
