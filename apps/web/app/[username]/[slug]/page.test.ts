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
}));

// Exercise the real route and ContentPageBody transformation without importing
// client presentation trees that this server-component unit never renders.
vi.mock('@/app/[username]/[slug]/PreferredDspRedirect', () => ({
  PreferredDspRedirect: () => null,
}));
vi.mock('@/app/[username]/[slug]/PreserveSearchRedirect', () => ({
  PreserveSearchRedirect: () => null,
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
      // Downstream fail-soft lookups (promo downloads, track list, entity
      // sameAs) are untouched by the fixture branch and still run against the
      // seeded fixture ids — they already degrade gracefully on a real DB
      // error, so there is nothing fixture-specific to bypass here.
      expect(hoisted.checkPromoDownloads).toHaveBeenCalledWith(
        'screen-cert-fixture-release',
        'jovie-screen-fixture',
        'screen-cert-release'
      );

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
        title: 'Screen Cert Fixture Release',
        slug: 'screen-cert-release',
        type: 'release',
      });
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
          title: 'Screen Cert Fixture Release',
          artworkUrl: '/images/demo/artwork-1.png',
          releaseDate: '2025-01-01T00:00:00.000Z',
        },
        artist: {
          name: 'Screen Cert Fixture',
          handle: 'jovie-screen-fixture',
          avatarUrl: null,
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
            url: 'https://open.spotify.com/search/Screen%20Cert%20Fixture',
          }),
          expect.objectContaining({
            key: 'apple_music',
            url: 'https://music.apple.com/us/search?term=Screen%20Cert%20Fixture',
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

    await expect(loadPage('take-me-over')).resolves.toMatchObject({
      props: { href: '/tim/take-me-over-with-tim-white' },
    });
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

    await expect(loadPage('take-me-over')).resolves.toMatchObject({
      props: { href: '/tim/all-this-noise-ep/take-me-over' },
    });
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

  it('delegates og/twitter images to the collocated branded share-card route', async () => {
    const { generateMetadata } = await import('./page');
    const metadata = await generateMetadata({
      params: Promise.resolve({ username: 'tim', slug: 'midnight-signal' }),
    });
    // No explicit images: file-based metadata serves the branded
    // 1200x630 /{username}/{slug}/opengraph-image card for both og:image
    // and twitter:image.
    expect(metadata.openGraph?.images).toBeUndefined();
    expect(metadata.twitter?.images).toBeUndefined();
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
    });
    expect(metadata.openGraph?.title).toContain('Midnight Signal');
    expect(metadata.openGraph?.title).toContain('Tim White');
  });

  it.each([
    [new Date('2000-01-01T00:00:00Z'), 'Sign up for launch alerts on Jovie.'],
    [null, 'Get notified when it launches.'],
  ])(
    'uses launch wording for unreleased metadata with reveal date %s',
    async (revealDate, copy) => {
      const content = await hoisted.getContentBySlug();
      hoisted.getContentBySlug.mockResolvedValue({
        ...content,
        releaseDate: new Date('2099-01-01T00:00:00Z'),
        revealDate,
      });
      const { generateMetadata } = await import('./page');
      const metadata = await generateMetadata({
        params: Promise.resolve({ username: 'tim', slug: 'midnight-signal' }),
      });

      expect(metadata.description).toContain(copy);
      expect(metadata.openGraph?.description).toBe(metadata.description);
      expect(metadata.twitter?.description).toBe(metadata.description);
    }
  );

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
    expect(metadata.title).toContain('Screen Cert Fixture Release');
    expect(metadata.title).toContain('Screen Cert Fixture');
  });
});
