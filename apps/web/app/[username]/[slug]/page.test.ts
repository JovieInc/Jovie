import { Suspense } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const hoisted = vi.hoisted(() => ({
  getCreatorByUsername: vi.fn(),
  getContentBySlug: vi.fn(),
  getFeaturedSmartLinkStaticParams: vi.fn(),
  getReleaseTrackList: vi.fn(),
  getUnpublishedReleasePresence: vi.fn(),
  findRedirectByOldSlug: vi.fn(),
  checkPromoDownloads: vi.fn(),
  resolveOpaqueInternalProfileUsername: vi.fn(),
  getArtistEntitySameAs: vi.fn(),
  ReleaseLandingPage: vi.fn(() => null),
  PreserveSearchRedirect: vi.fn(() => null),
}));

// Exercise the real route and ContentPageBody transformation without importing
// client presentation trees that this server-component unit never renders.
vi.mock('@/app/[username]/[slug]/PreferredDspRedirect', () => ({
  PreferredDspRedirect: () => null,
}));
vi.mock('@/app/[username]/[slug]/PreserveSearchRedirect', () => ({
  PreserveSearchRedirect: hoisted.PreserveSearchRedirect,
}));
vi.mock('@/app/r/[slug]/ReleaseLandingPage', () => ({
  ReleaseLandingPage: hoisted.ReleaseLandingPage,
}));
vi.mock('@/features/release', () => ({
  MysteryReleasePage: () => null,
  ScheduledReleasePage: () => null,
  UnreleasedReleaseHero: () => null,
  VideoReleasePage: () => null,
}));

vi.mock('./_lib/data', () => ({
  getCreatorByUsername: hoisted.getCreatorByUsername,
  getContentBySlug: hoisted.getContentBySlug,
  getFeaturedSmartLinkStaticParams: hoisted.getFeaturedSmartLinkStaticParams,
  getReleaseTrackList: hoisted.getReleaseTrackList,
  getUnpublishedReleasePresence: hoisted.getUnpublishedReleasePresence,
  checkPromoDownloads: hoisted.checkPromoDownloads,
}));
vi.mock('@/lib/discography/slug', () => ({
  findRedirectByOldSlug: hoisted.findRedirectByOldSlug,
}));
vi.mock('@/constants/app', async importOriginal => {
  const actual = await importOriginal<typeof import('@/constants/app')>();
  return { ...actual, BASE_URL: 'https://jov.ie' };
});
vi.mock('@/lib/profile/opaque-internal-profile-handle.server', () => ({
  resolveOpaqueInternalProfileUsername:
    hoisted.resolveOpaqueInternalProfileUsername,
}));
vi.mock('@/lib/entity/queries', () => ({
  getArtistEntitySameAs: hoisted.getArtistEntitySameAs,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  permanentRedirect: (path: string) => {
    throw new Error(`permanentRedirect:${path}`);
  },
}));

describe('smartlink screen-cert fixture branch (JOV-7127)', () => {
  // Keep a cold route import inside the existing hook budget.
  beforeAll(async () => {
    await import('./page');
  }, 30_000);

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolveOpaqueInternalProfileUsername.mockResolvedValue({
      action: 'serve',
    });
    hoisted.getArtistEntitySameAs.mockResolvedValue([]);
    hoisted.getReleaseTrackList.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the promo download lookup for real published releases in the fixture runtime', async () => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    hoisted.getCreatorByUsername.mockResolvedValue({
      id: 'creator-1',
      usernameNormalized: 'artist',
      settings: null,
    });
    hoisted.getContentBySlug.mockResolvedValue({
      id: 'real-release',
      type: 'release',
      title: 'Published release',
      slug: 'published-release',
      releaseDate: new Date('2025-01-01'),
      providerLinks: [],
    });
    const downloadUrl = '/artist/published-release/download';
    hoisted.checkPromoDownloads.mockResolvedValueOnce(downloadUrl);

    const { default: Page } = await import('./page');
    const element = await Page({
      params: Promise.resolve({
        username: 'artist',
        slug: 'published-release',
      }),
    });

    expect(hoisted.checkPromoDownloads).toHaveBeenCalledExactlyOnceWith(
      'real-release',
      'artist',
      'published-release'
    );
    const children = (
      element as unknown as {
        props: { children: Array<{ props?: { downloadUrl?: string } }> };
      }
    ).props.children;
    expect(children.at(-1)?.props?.downloadUrl).toBe(downloadUrl);
  });

  it('uses normal creator lookup for the reserved handle when both fixture gates are disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '0');
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '0');
    vi.stubEnv('VERCEL_ENV', '');
    hoisted.getCreatorByUsername.mockResolvedValue(null);

    const { default: ContentSmartLinkPage } = await import('./page');
    await expect(
      ContentSmartLinkPage({
        params: Promise.resolve({
          username: 'jovie-screen-fixture',
          slug: 'screen-cert-release',
        }),
      })
    ).resolves.toMatchObject({ type: Suspense });

    expect(hoisted.getCreatorByUsername).toHaveBeenCalledWith(
      'jovie-screen-fixture'
    );
    expect(hoisted.getContentBySlug).not.toHaveBeenCalled();
  });

  it.each(['PUBLIC_NOAUTH_SMOKE', 'NEXT_PUBLIC_E2E_MODE'] as const)(
    'renders the seeded fixture release when %s alone enables the gate',
    async flag => {
      vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '0');
      vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '0');
      vi.stubEnv(flag, '1');
      vi.stubEnv('VERCEL_ENV', '');

      const { default: ContentSmartLinkPage } = await import('./page');
      const element = await ContentSmartLinkPage({
        params: Promise.resolve({
          username: 'jovie-screen-fixture',
          slug: 'screen-cert-release',
        }),
      });

      expect(hoisted.getCreatorByUsername).not.toHaveBeenCalled();
      expect(hoisted.getContentBySlug).not.toHaveBeenCalled();
      expect(hoisted.checkPromoDownloads).not.toHaveBeenCalled();

      const children = (
        element as unknown as { props: { children: unknown[] } }
      ).props.children as Array<{
        type: unknown;
        props?: Record<string, unknown>;
      }>;
      const contentBody = children.at(-1) as {
        type: unknown;
        props: Record<string, unknown>;
      };
      expect(contentBody.props.creator).toMatchObject({
        usernameNormalized: 'jovie-screen-fixture',
      });
      expect(contentBody.props.content).toMatchObject({
        title: 'Glass Coast',
        slug: 'screen-cert-release',
        type: 'release',
      });
      expect(contentBody.props.downloadUrl).toBeNull();
      expect(contentBody.props).toMatchObject({
        isUnreleased: false,
        releasePhase: 'released',
        showUnreleasedHero: false,
      });
      const renderContentBody = contentBody.type as (
        props: Record<string, unknown>
      ) => { type: unknown; props: Record<string, unknown> };
      const rendered = renderContentBody(contentBody.props);
      expect(rendered.type).toBe(hoisted.ReleaseLandingPage);
      expect(rendered.props).toMatchObject({
        release: {
          title: 'Glass Coast',
          artworkUrl: '/img/demo-artists/ivo-lindqvist/glass-coast.webp',
          releaseDate: '2026-06-19T00:00:00.000Z',
        },
        artist: {
          name: 'Ivo Lindqvist',
          handle: 'jovie-screen-fixture',
          avatarUrl: '/img/demo-artists/ivo-lindqvist/white-building.webp',
        },
        tracking: {
          contentType: 'release',
          contentId: 'screen-cert-fixture-release',
          smartLinkSlug: 'screen-cert-release',
        },
        claimBanner: null,
      });
      expect(rendered.props.providers).toEqual(contentBody.props.allProviders);
      expect(rendered.props.providers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'spotify',
            url: 'https://open.spotify.com/search/Glass%20Coast%20Ivo%20Lindqvist',
          }),
          expect.objectContaining({
            key: 'apple_music',
            url: 'https://music.apple.com/us/search?term=Glass%20Coast%20Ivo%20Lindqvist',
          }),
        ])
      );
    }
  );

  it('404s the fixture handle for any slug other than the registered fixture release', async () => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    vi.stubEnv('VERCEL_ENV', '');

    const { default: ContentSmartLinkPage } = await import('./page');
    await expect(
      ContentSmartLinkPage({
        params: Promise.resolve({
          username: 'jovie-screen-fixture',
          slug: 'not-the-fixture-slug',
        }),
      })
    ).resolves.toMatchObject({ type: Suspense });

    expect(hoisted.getCreatorByUsername).not.toHaveBeenCalled();
    expect(hoisted.getContentBySlug).not.toHaveBeenCalled();
  });

  it('never admits the fixture branch on a real production deployment', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    hoisted.getCreatorByUsername.mockResolvedValue(null);

    const { default: ContentSmartLinkPage } = await import('./page');
    await expect(
      ContentSmartLinkPage({
        params: Promise.resolve({
          username: 'jovie-screen-fixture',
          slug: 'screen-cert-release',
        }),
      })
    ).resolves.toMatchObject({ type: Suspense });

    expect(hoisted.getCreatorByUsername).toHaveBeenCalledWith(
      'jovie-screen-fixture'
    );
    expect(hoisted.getContentBySlug).not.toHaveBeenCalled();
  });

  it('uses normal creator lookup for an ordinary handle even when both fixture gates are enabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    vi.stubEnv('VERCEL_ENV', '');
    hoisted.getCreatorByUsername.mockResolvedValue(null);

    const { default: ContentSmartLinkPage } = await import('./page');
    await expect(
      ContentSmartLinkPage({
        params: Promise.resolve({
          username: 'ordinary-artist',
          slug: 'screen-cert-release',
        }),
      })
    ).resolves.toMatchObject({ type: Suspense });
    expect(hoisted.getCreatorByUsername).toHaveBeenCalledWith(
      'ordinary-artist'
    );
    expect(hoisted.getContentBySlug).not.toHaveBeenCalled();
  });
});

describe('superseded base slug route resolution', () => {
  const trackFallback = {
    type: 'track',
    slug: 'take-me-over',
    title: 'Take Me Over',
    releaseSlug: 'all-this-noise-ep',
    providerLinks: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolveOpaqueInternalProfileUsername.mockResolvedValue({
      action: 'serve',
    });
    hoisted.getCreatorByUsername.mockResolvedValue({
      id: 'creator-1',
      username: 'tim',
      usernameNormalized: 'tim',
      displayName: 'Tim White',
      userId: 'user-1',
      avatarUrl: null,
      settings: {},
    });
    hoisted.getContentBySlug.mockResolvedValue(null);
    hoisted.findRedirectByOldSlug.mockResolvedValue(null);
    hoisted.getUnpublishedReleasePresence.mockResolvedValue(null);
  });

  async function loadPage(slug: string) {
    const { default: Page } = await import('./page');
    return Page({ params: Promise.resolve({ username: 'tim', slug }) });
  }

  function expectClientHop(element: unknown, href: string) {
    const hop = element as { type: unknown; props: { href: string } };
    expect(hop.type).toBe(hoisted.PreserveSearchRedirect);
    expect(hop.props.href).toBe(href);
  }

  it('hands a short track URL to the query-preserving hop without touching the request', async () => {
    hoisted.getContentBySlug.mockResolvedValue({
      type: 'track',
      releaseSlug: 'album',
      slug: 'song',
    });
    const { default: Page } = await import('./page');
    // On-demand ISR throws on any searchParams read, so this getter throws too.
    const params = Promise.resolve({ username: 'tim', slug: 'song' });
    const props = Object.defineProperty({ params }, 'searchParams', {
      get: () => expect.unreachable('DYNAMIC_SERVER_USAGE'),
    });
    expectClientHop(await Page(props), '/tim/album/song');
  });

  it('308s /tim/take-me-over to /tim/take-me-over-2 when the resolver finds the single published sibling', async () => {
    hoisted.findRedirectByOldSlug.mockResolvedValue({
      type: 'release',
      currentSlug: 'take-me-over-2',
    });
    await expect(loadPage('take-me-over')).rejects.toThrow(
      'permanentRedirect:/tim/take-me-over-2'
    );
    // Default call: superseded fallback is on for the public content route.
    expect(hoisted.findRedirectByOldSlug).toHaveBeenCalledWith(
      'creator-1',
      'take-me-over'
    );
  });

  it('honors a legacy release redirect before the nested track fallback', async () => {
    hoisted.getContentBySlug.mockResolvedValue(trackFallback);
    hoisted.findRedirectByOldSlug.mockResolvedValue({
      type: 'release',
      currentSlug: 'take-me-over-with-tim-white',
    });

    const hop = await loadPage('take-me-over');
    expectClientHop(hop, '/tim/take-me-over-with-tim-white');
  });

  it('advertises the release canonical for the redirect page', async () => {
    hoisted.getContentBySlug.mockResolvedValue(trackFallback);
    hoisted.findRedirectByOldSlug.mockResolvedValue({
      type: 'release',
      currentSlug: 'take-me-over-with-tim-white',
    });
    const { generateMetadata } = await import('./page');

    await expect(
      generateMetadata({
        params: Promise.resolve({ username: 'tim', slug: 'take-me-over' }),
      })
    ).resolves.toEqual({
      alternates: {
        canonical: 'https://jov.ie/tim/take-me-over-with-tim-white',
      },
    });
  });

  it.each([
    null,
    { type: 'track', currentSlug: 'some-other-track' },
    { type: 'release', currentSlug: 'take-me-over' },
  ])('keeps the nested track path for an unusable alias: %j', async alias => {
    hoisted.getContentBySlug.mockResolvedValue(trackFallback);
    hoisted.findRedirectByOldSlug.mockResolvedValue(alias);

    const hop = await loadPage('take-me-over');
    expectClientHop(hop, '/tim/all-this-noise-ep/take-me-over');
  });

  it('falls through to the placeholder lookup / 404 when the resolver declines (seaside-heights, multi-candidate)', async () => {
    await expect(loadPage('seaside-heights')).resolves.toMatchObject({
      type: Suspense,
    });
    expect(hoisted.getUnpublishedReleasePresence).toHaveBeenCalledWith(
      'creator-1',
      'seaside-heights'
    );
  });
});

describe('release share metadata (JOV-9626)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.resolveOpaqueInternalProfileUsername.mockResolvedValue({
      action: 'serve',
    });
    hoisted.getCreatorByUsername.mockResolvedValue({
      id: 'creator-1',
      username: 'tim',
      usernameNormalized: 'tim',
      displayName: 'Tim White',
      userId: 'user-1',
      avatarUrl: null,
      settings: {},
    });
    hoisted.getContentBySlug.mockResolvedValue({
      type: 'release',
      id: 'content-1',
      slug: 'midnight-signal',
      title: 'Midnight Signal',
      releaseDate: new Date('2026-01-01'),
      revealDate: null,
      artworkUrl: 'https://i.scdn.co/image/cover',
      artworkSizes: null,
      providerLinks: [],
      primaryArtists: [],
    });
  });

  it('advertises the branded share card on the configured public origin', async () => {
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({
      params: Promise.resolve({ username: 'tim', slug: 'midnight-signal' }),
    });
    const images = [
      {
        url: 'https://jov.ie/tim/midnight-signal/opengraph-image',
        alt: 'Release share card on Jovie with artwork, title and artist',
        type: 'image/png',
        width: 1200,
        height: 630,
      },
    ];
    expect(metadata.openGraph?.images).toEqual(images);
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      images,
    });
    expect(metadata.openGraph?.title).toContain('Midnight Signal');
    expect(metadata.openGraph?.title).toContain('Tim White');
  });

  it('resolves seeded screen-cert fixture metadata without hitting creator DB lookups', async () => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '0');
    vi.stubEnv('VERCEL_ENV', '');
    hoisted.getCreatorByUsername.mockClear();
    hoisted.getContentBySlug.mockClear();

    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({
      params: Promise.resolve({
        username: 'jovie-screen-fixture',
        slug: 'screen-cert-release',
      }),
    });

    expect(hoisted.getCreatorByUsername).not.toHaveBeenCalled();
    expect(hoisted.getContentBySlug).not.toHaveBeenCalled();
    expect(metadata.title).toContain('Glass Coast');
    expect(metadata.title).toContain('Ivo Lindqvist');
  });
});
