import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMetadata } from '@/app/[username]/[slug]/page';

const {
  getContentBySlugMock,
  getCreatorByUsernameMock,
  getCreatorPlanMock,
  getFeaturedSmartLinkStaticParamsMock,
  getTrackBySlugInReleaseMock,
  hasProfileModeAliasContentCandidateMock,
  getUnpublishedReleasePresenceMock,
  findRedirectByOldSlugMock,
  notFoundMock,
  permanentRedirectMock,
  redirectMock,
} = vi.hoisted(() => ({
  getContentBySlugMock: vi.fn(),
  getCreatorByUsernameMock: vi.fn(),
  getCreatorPlanMock: vi.fn(),
  getFeaturedSmartLinkStaticParamsMock: vi.fn().mockResolvedValue([]),
  getTrackBySlugInReleaseMock: vi.fn(),
  hasProfileModeAliasContentCandidateMock: vi.fn(),
  getUnpublishedReleasePresenceMock: vi.fn(),
  findRedirectByOldSlugMock: vi.fn(),
  notFoundMock: vi.fn(),
  permanentRedirectMock: vi.fn(),
  redirectMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: notFoundMock,
  permanentRedirect: permanentRedirectMock,
  redirect: redirectMock,
}));

vi.mock('@/app/[username]/[slug]/PreferredDspRedirect', () => ({
  PreferredDspRedirect: () => null,
}));

vi.mock('@/app/[username]/[slug]/PreserveSearchRedirect', () => ({
  PreserveSearchRedirect: () => null,
}));

vi.mock('@/app/r/[slug]/ReleaseLandingPage', () => ({
  ReleaseLandingPage: () => null,
}));

vi.mock('@/features/release', () => ({
  ScheduledReleasePage: () => null,
  UnreleasedReleaseHero: () => null,
}));

vi.mock('@/app/[username]/[slug]/_lib/data', () => ({
  checkPromoDownloads: vi.fn(),
  getContentBySlug: getContentBySlugMock,
  getCreatorByUsername: getCreatorByUsernameMock,
  getCreatorPlan: getCreatorPlanMock,
  getFeaturedSmartLinkStaticParams: getFeaturedSmartLinkStaticParamsMock,
  getReleaseTrackList: vi.fn(),
  getTrackBySlugInRelease: getTrackBySlugInReleaseMock,
  getUnpublishedReleasePresence: getUnpublishedReleasePresenceMock,
}));

vi.mock('@/lib/discography/slug', () => ({
  findRedirectByOldSlug: findRedirectByOldSlugMock,
}));

vi.mock('@/app/[username]/[...slug]/_lib/content-candidate', () => ({
  hasProfileModeAliasContentCandidate: hasProfileModeAliasContentCandidateMock,
}));

vi.mock('@/lib/entity/queries', () => ({
  getArtistEntitySameAs: vi.fn().mockResolvedValue([]),
}));

describe('smart-link metadata', () => {
  beforeEach(() => {
    vi.resetModules();
    getCreatorByUsernameMock.mockReset();
    getContentBySlugMock.mockReset();
    hasProfileModeAliasContentCandidateMock.mockReset();
    hasProfileModeAliasContentCandidateMock.mockResolvedValue(false);
    getUnpublishedReleasePresenceMock.mockReset();
    getUnpublishedReleasePresenceMock.mockResolvedValue(null);
    findRedirectByOldSlugMock.mockReset();
    findRedirectByOldSlugMock.mockResolvedValue(null);
    notFoundMock.mockReset();
    notFoundMock.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
    permanentRedirectMock.mockReset();
    permanentRedirectMock.mockImplementation(() => {
      throw new Error('NEXT_PERMANENT_REDIRECT');
    });
    redirectMock.mockReset();
    redirectMock.mockImplementation(() => {
      throw new Error('NEXT_REDIRECT');
    });
    getFeaturedSmartLinkStaticParamsMock.mockResolvedValue([]);
    getCreatorPlanMock.mockReset();
    getCreatorPlanMock.mockResolvedValue({
      canAccessFutureReleases: true,
    });
    getTrackBySlugInReleaseMock.mockReset();
    getTrackBySlugInReleaseMock.mockResolvedValue(null);

    getCreatorByUsernameMock.mockResolvedValue({
      id: 'creator-1',
      username: 'dualipa',
      usernameNormalized: 'dualipa',
      displayName: 'Dua Lipa',
    });
  });

  it('uses the nested canonical URL without publishing preview audio', async () => {
    getContentBySlugMock.mockResolvedValue({
      id: 'track-1',
      type: 'track',
      slug: 'neon-skyline',
      releaseSlug: 'future-nostalgia',
      title: 'Neon Skyline',
      artworkUrl: 'https://example.com/cover.jpg',
      artworkSizes: null,
      releaseDate: new Date('2024-01-01T00:00:00Z'),
      providerLinks: [{ providerId: 'spotify', url: 'https://spotify.test' }],
      previewUrl: 'https://example.com/preview.mp3',
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ username: 'dualipa', slug: 'neon-skyline' }),
    });

    expect(metadata.alternates?.canonical).toBe(
      'https://jov.ie/dualipa/future-nostalgia/neon-skyline'
    );
    expect(metadata.openGraph?.url).toBe(
      'https://jov.ie/dualipa/future-nostalgia/neon-skyline'
    );
    expect(metadata.openGraph?.audio).toBeUndefined();
  });

  it('keeps the short canonical URL for standalone releases', async () => {
    getContentBySlugMock.mockResolvedValue({
      id: 'release-1',
      type: 'release',
      slug: 'future-nostalgia',
      releaseSlug: null,
      title: 'Future Nostalgia',
      artworkUrl: 'https://example.com/cover.jpg',
      artworkSizes: null,
      releaseDate: new Date('2024-01-01T00:00:00Z'),
      providerLinks: [{ providerId: 'spotify', url: 'https://spotify.test' }],
      previewUrl: null,
      releaseType: 'album',
      totalTracks: 11,
      credits: null,
      durationMs: null,
      isrc: null,
      trackNumber: null,
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({
        username: 'dualipa',
        slug: 'future-nostalgia',
      }),
    });

    expect(metadata.alternates?.canonical).toBe(
      'https://jov.ie/dualipa/future-nostalgia'
    );
    expect(metadata.openGraph?.url).toBe(
      'https://jov.ie/dualipa/future-nostalgia'
    );
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it('includes every canonical primary artist in the Wheels Up SmartLink byline metadata', async () => {
    getCreatorByUsernameMock.mockResolvedValue({
      id: 'creator-tim',
      username: 'timwhite',
      usernameNormalized: 'timwhite',
      displayName: 'Tim White',
    });
    getContentBySlugMock.mockResolvedValue({
      id: 'release-wheels-up',
      type: 'release',
      slug: 'wheels-up',
      releaseSlug: null,
      title: 'Wheels Up',
      artworkUrl: 'https://example.com/wheels-up.jpg',
      artworkSizes: null,
      releaseDate: new Date('2026-01-01T00:00:00Z'),
      providerLinks: [{ providerId: 'spotify', url: 'https://spotify.test' }],
      previewUrl: null,
      releaseType: 'single',
      totalTracks: 1,
      credits: [
        {
          role: 'main_artist',
          label: 'Primary artist',
          entries: [
            {
              artistId: 'artist-tim',
              name: 'Tim White',
              handle: 'timwhite',
              role: 'main_artist',
              position: 0,
            },
            {
              artistId: 'artist-lynx',
              name: 'LYNX',
              handle: null,
              role: 'main_artist',
              position: 1,
            },
          ],
        },
      ],
      primaryArtists: [
        {
          artistId: 'artist-tim',
          name: 'Tim White',
          handle: 'timwhite',
          role: 'main_artist',
          position: 0,
        },
        {
          artistId: 'artist-lynx',
          name: 'LYNX',
          handle: null,
          role: 'main_artist',
          position: 1,
        },
      ],
      durationMs: null,
      isrc: null,
      trackNumber: null,
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({
        username: 'timwhite',
        slug: 'wheels-up',
      }),
    });

    expect(metadata.title).toBe('Wheels Up by Tim White and LYNX - Stream Now');
    expect(metadata.openGraph?.title).toBe('Wheels Up by Tim White and LYNX');
    expect(String(metadata.description)).toContain('Tim White and LYNX');
  });

  it('renders published content before considering a matching mode alias', async () => {
    hasProfileModeAliasContentCandidateMock.mockResolvedValue(true);
    findRedirectByOldSlugMock.mockResolvedValue({
      currentSlug: 'renamed-music',
    });
    getContentBySlugMock.mockResolvedValue({
      id: 'track-music',
      type: 'track',
      slug: 'music',
      releaseSlug: null,
      releaseId: null,
      releaseTitle: null,
      title: 'Music',
      artworkUrl: 'https://example.com/music.jpg',
      artworkSizes: null,
      releaseDate: new Date('2024-01-01T00:00:00Z'),
      revealDate: null,
      providerLinks: [],
      previewUrl: null,
      previewMetadata: null,
      releaseType: null,
      totalTracks: null,
      credits: null,
      durationMs: null,
      isrc: null,
      trackNumber: null,
    });

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );
    const result = await ProfileAliasResolverPage({
      params: Promise.resolve({
        username: 'dualipa',
        slug: ['music', '__profile-mode-alias', 'resolve', 'qr'],
      }),
    });

    expect(result).toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(permanentRedirectMock).not.toHaveBeenCalled();
    expect(getUnpublishedReleasePresenceMock).toHaveBeenCalledOnce();
  });

  it('keeps collision-safe alias decisions eligible for on-demand ISR without deprecated route config', async () => {
    const routeModule = await import('@/app/[username]/[...slug]/page');

    expect(routeModule.generateStaticParams()).toEqual([]);
    expect(routeModule.revalidate).toBe(300);
    expect(routeModule).not.toHaveProperty('preferredRegion');
  });

  it('returns redirect-sink metadata without loading the smart-link resolver after definite content misses', async () => {
    const { generateMetadata } = await import(
      '@/app/[username]/[...slug]/page'
    );

    const metadata = await generateMetadata({
      params: Promise.resolve({
        username: 'dualipa',
        slug: ['listen', '__profile-mode-alias', 'resolve'],
      }),
    });

    expect(metadata).toEqual({ robots: { index: false, follow: false } });
    expect(hasProfileModeAliasContentCandidateMock).toHaveBeenCalledWith(
      'creator-1',
      'listen'
    );
    expect(getContentBySlugMock).not.toHaveBeenCalled();
  });

  it('delegates candidate metadata to the canonical smart-link resolver', async () => {
    hasProfileModeAliasContentCandidateMock.mockResolvedValue(true);
    getContentBySlugMock.mockResolvedValue({
      id: 'track-music',
      type: 'track',
      slug: 'music',
      releaseSlug: null,
      title: 'Music',
      artworkUrl: 'https://example.com/music.jpg',
      artworkSizes: null,
      releaseDate: new Date('2024-01-01T00:00:00Z'),
      providerLinks: [],
      previewUrl: null,
    });

    const { generateMetadata } = await import(
      '@/app/[username]/[...slug]/page'
    );
    const metadata = await generateMetadata({
      params: Promise.resolve({
        username: 'dualipa',
        slug: ['music', '__profile-mode-alias', 'resolve'],
      }),
    });

    expect(metadata.alternates?.canonical).toBe('https://jov.ie/dualipa/music');
    expect(getContentBySlugMock).toHaveBeenCalledWith('creator-1', 'music');
  });

  it('uses a matching mode alias after definite content misses', async () => {
    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );

    await expect(
      ProfileAliasResolverPage({
        params: Promise.resolve({
          username: 'dualipa',
          slug: ['music', '__profile-mode-alias', 'resolve', 'qr'],
        }),
      })
    ).rejects.toThrow('NEXT_REDIRECT');
    expect(getUnpublishedReleasePresenceMock).toHaveBeenCalledWith(
      'creator-1',
      'music',
      { onError: 'throw' }
    );
    // Mode aliases opt out of the superseded-base-slug fallback.
    expect(findRedirectByOldSlugMock).toHaveBeenCalledWith(
      'creator-1',
      'music',
      { includeSuperseded: false, onError: 'throw' }
    );
    expect(getContentBySlugMock).not.toHaveBeenCalled();
    expect(redirectMock).toHaveBeenCalledWith('/dualipa?mode=listen&source=qr');
  });

  it.each(['email blast', 'a/b', 'x#y', 'q'.repeat(65)])(
    'drops unsupported cache-key source %s without breaking the alias',
    async source => {
      getContentBySlugMock.mockResolvedValue(null);

      const { default: ProfileAliasResolverPage } = await import(
        '@/app/[username]/[...slug]/page'
      );

      await expect(
        ProfileAliasResolverPage({
          params: Promise.resolve({
            username: 'dualipa',
            slug: ['music', '__profile-mode-alias', 'resolve', source],
          }),
        })
      ).rejects.toThrow('NEXT_REDIRECT');
      expect(redirectMock).toHaveBeenCalledWith('/dualipa?mode=listen');
    }
  );

  it('does not convert failed collision checks into a cached mode redirect', async () => {
    getContentBySlugMock.mockResolvedValue(null);
    findRedirectByOldSlugMock.mockRejectedValue(
      new Error('collision lookup unavailable')
    );

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );

    await expect(
      ProfileAliasResolverPage({
        params: Promise.resolve({
          username: 'dualipa',
          slug: ['music', '__profile-mode-alias', 'resolve'],
        }),
      })
    ).rejects.toThrow('collision lookup unavailable');
    expect(redirectMock).not.toHaveBeenCalled();
    expect(permanentRedirectMock).not.toHaveBeenCalled();
  });

  it('fails closed when the content-candidate check is uncertain', async () => {
    hasProfileModeAliasContentCandidateMock.mockRejectedValue(
      new Error('candidate lookup unavailable')
    );

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );

    await expect(
      ProfileAliasResolverPage({
        params: Promise.resolve({
          username: 'dualipa',
          slug: ['listen', '__profile-mode-alias', 'resolve'],
        }),
      })
    ).rejects.toThrow('candidate lookup unavailable');
    expect(getContentBySlugMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(permanentRedirectMock).not.toHaveBeenCalled();
  });

  it('keeps renamed-release redirects ahead of matching mode aliases', async () => {
    getContentBySlugMock.mockResolvedValue(null);
    findRedirectByOldSlugMock.mockResolvedValue({
      currentSlug: 'renamed-music',
    });
    getUnpublishedReleasePresenceMock.mockResolvedValue({
      id: 'unpublished-music',
    });

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );

    await expect(
      ProfileAliasResolverPage({
        params: Promise.resolve({
          username: 'dualipa',
          slug: ['music', '__profile-mode-alias', 'resolve'],
        }),
      })
    ).rejects.toThrow('NEXT_PERMANENT_REDIRECT');
    expect(permanentRedirectMock).toHaveBeenCalledWith(
      '/dualipa/renamed-music'
    );
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('keeps renamed-release redirects after a conservative candidate falls through', async () => {
    hasProfileModeAliasContentCandidateMock.mockResolvedValue(true);
    getContentBySlugMock.mockResolvedValue(null);
    findRedirectByOldSlugMock.mockResolvedValue({
      currentSlug: 'renamed-music',
    });

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );

    await expect(
      ProfileAliasResolverPage({
        params: Promise.resolve({
          username: 'dualipa',
          slug: ['music', '__profile-mode-alias', 'resolve'],
        }),
      })
    ).rejects.toThrow('NEXT_PERMANENT_REDIRECT');
    expect(getContentBySlugMock).toHaveBeenCalledWith('creator-1', 'music');
    expect(permanentRedirectMock).toHaveBeenCalledWith(
      '/dualipa/renamed-music'
    );
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('keeps unpublished collisions on the canonical smart-link renderer', async () => {
    hasProfileModeAliasContentCandidateMock.mockResolvedValue(true);
    getContentBySlugMock.mockResolvedValue(null);
    getUnpublishedReleasePresenceMock.mockResolvedValue({
      id: 'unpublished-music',
    });

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );
    const result = await ProfileAliasResolverPage({
      params: Promise.resolve({
        username: 'dualipa',
        slug: ['music', '__profile-mode-alias', 'resolve'],
      }),
    });

    expect(result).toBeTruthy();
    expect(permanentRedirectMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('starts candidate and independent alias collision checks in parallel', async () => {
    let resolveCandidateLookup: ((value: false) => void) | undefined;
    let resolveRedirectLookup: ((value: null) => void) | undefined;
    let resolveUnpublishedLookup: ((value: null) => void) | undefined;
    hasProfileModeAliasContentCandidateMock.mockImplementation(
      () =>
        new Promise<false>(resolve => {
          resolveCandidateLookup = resolve;
        })
    );
    findRedirectByOldSlugMock.mockImplementation(
      () =>
        new Promise<null>(resolve => {
          resolveRedirectLookup = resolve;
        })
    );
    getUnpublishedReleasePresenceMock.mockImplementation(
      () =>
        new Promise<null>(resolve => {
          resolveUnpublishedLookup = resolve;
        })
    );

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );
    const result = ProfileAliasResolverPage({
      params: Promise.resolve({
        username: 'dualipa',
        slug: ['music', '__profile-mode-alias', 'resolve'],
      }),
    });

    await vi.waitFor(() => {
      expect(hasProfileModeAliasContentCandidateMock).toHaveBeenCalledOnce();
      expect(findRedirectByOldSlugMock).toHaveBeenCalledOnce();
      expect(getUnpublishedReleasePresenceMock).toHaveBeenCalledOnce();
    });
    resolveCandidateLookup?.(false);
    resolveRedirectLookup?.(null);
    resolveUnpublishedLookup?.(null);
    await expect(result).rejects.toThrow('NEXT_REDIRECT');
    expect(getContentBySlugMock).not.toHaveBeenCalled();
  });

  it('settles collision failures while published-content lookup is pending', async () => {
    hasProfileModeAliasContentCandidateMock.mockResolvedValue(true);
    let resolveContentLookup:
      | ((value: { id: string; type: string; slug: string }) => void)
      | undefined;
    getContentBySlugMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveContentLookup = resolve;
        })
    );
    findRedirectByOldSlugMock.mockRejectedValue(
      new Error('collision lookup unavailable')
    );

    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );
    const result = ProfileAliasResolverPage({
      params: Promise.resolve({
        username: 'dualipa',
        slug: ['music', '__profile-mode-alias', 'resolve'],
      }),
    });

    await vi.waitFor(() => {
      expect(findRedirectByOldSlugMock).toHaveBeenCalledOnce();
    });
    await Promise.resolve();
    resolveContentLookup?.({ id: 'track-music', type: 'track', slug: 'music' });

    await expect(result).resolves.toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('keeps direct marker paths for arbitrary slugs on the catch-all 404', async () => {
    const { default: ProfileAliasResolverPage } = await import(
      '@/app/[username]/[...slug]/page'
    );
    const { default: PublicNotFound } = await import(
      '@/app/[username]/not-found'
    );
    const slug = ['future-nostalgia', '__profile-mode-alias', 'resolve'];
    const params = Promise.resolve({ username: 'dualipa', slug });
    await expect(ProfileAliasResolverPage({ params })).resolves.toMatchObject({
      props: { fallback: { type: PublicNotFound } },
    });
    expect(getCreatorByUsernameMock).not.toHaveBeenCalled();
    expect(getContentBySlugMock).not.toHaveBeenCalled();
  });

  it('renders MusicAlbum JSON-LD byArtist with the accepted credited artist, not the profile owner', async () => {
    getCreatorByUsernameMock.mockResolvedValue({
      id: 'creator-hello',
      username: 'hello',
      usernameNormalized: 'hello',
      displayName: 'hello',
    });
    getContentBySlugMock.mockResolvedValue({
      id: 'release-paradise',
      type: 'release',
      slug: 'a-town-called-paradise-deluxe',
      releaseSlug: null,
      title: 'A Town Called Paradise (Deluxe)',
      artworkUrl: null,
      artworkSizes: null,
      releaseDate: new Date('2024-07-01T00:00:00Z'),
      revealDate: null,
      providerLinks: [
        { providerId: 'spotify', url: 'https://open.spotify.com/album/1' },
      ],
      releaseType: 'album',
      totalTracks: null,
      credits: [
        {
          role: 'main_artist',
          label: 'Primary artist',
          entries: [
            {
              artistId: 'artist-tiesto',
              name: 'Tiësto',
              handle: null,
              role: 'main_artist',
              position: 0,
            },
          ],
        },
      ],
      primaryArtists: [
        {
          artistId: 'artist-tiesto',
          name: 'Tiësto',
          handle: null,
          role: 'main_artist',
          position: 0,
          isPrimary: true,
        },
      ],
      durationMs: null,
      isrc: null,
      trackNumber: null,
    });

    const { default: ContentSmartLinkPage } = await import(
      '@/app/[username]/[slug]/page'
    );
    const node = await ContentSmartLinkPage({
      params: Promise.resolve({
        username: 'hello',
        slug: 'a-town-called-paradise-deluxe',
      }),
    });

    // Extract the JSON-LD script payload from the rendered server tree.
    function findJsonLd(element: unknown): string | null {
      if (!element || typeof element !== 'object') return null;
      const record = element as Record<string, unknown>;
      const props = record.props as Record<string, unknown> | undefined;
      if (
        record.type === 'script' &&
        (props?.type as string | undefined) === 'application/ld+json' &&
        props
      ) {
        return String(props.children);
      }
      const children = record.children ?? props?.children;
      if (Array.isArray(children)) {
        for (const child of children) {
          const found = findJsonLd(child);
          if (found) return found;
        }
      }
      return null;
    }

    const jsonLd = findJsonLd(node);
    expect(jsonLd).toBeTruthy();
    const graph = JSON.parse(jsonLd as string)['@graph'] as Record<
      string,
      unknown
    >[];
    const musicSchema = graph.find(item => {
      const nodeType = item['@type'];
      return Array.isArray(nodeType)
        ? nodeType.includes('MusicAlbum')
        : nodeType === 'MusicAlbum';
    });
    expect(musicSchema).toBeDefined();
    // Owner is "hello"; the accepted credited primary artist is Tiësto.
    expect(musicSchema?.byArtist).toEqual({
      '@type': ['MusicGroup', 'Person'],
      name: 'Tiësto',
    });
    expect((musicSchema?.byArtist as Record<string, unknown>).name).not.toBe(
      'hello'
    );
  });

  it('renders track deep-link MusicRecording JSON-LD byArtist with the accepted credited artist', async () => {
    getCreatorByUsernameMock.mockResolvedValue({
      id: 'creator-hello',
      username: 'hello',
      usernameNormalized: 'hello',
      displayName: 'hello',
    });
    getContentBySlugMock.mockResolvedValue({
      id: 'release-paradise',
      type: 'release',
      slug: 'a-town-called-paradise-deluxe',
      releaseSlug: null,
      title: 'A Town Called Paradise (Deluxe)',
      artworkUrl: null,
      artworkSizes: null,
      releaseDate: new Date('2024-07-01T00:00:00Z'),
      revealDate: null,
      providerLinks: [],
      releaseType: 'album',
      totalTracks: null,
      durationMs: null,
      isrc: null,
      trackNumber: null,
    });
    getTrackBySlugInReleaseMock.mockResolvedValue({
      id: 'recording-red-lights',
      type: 'track',
      slug: 'red-lights',
      title: 'Red Lights',
      artworkUrl: null,
      artworkSizes: null,
      releaseDate: new Date('2024-07-01T00:00:00Z'),
      revealDate: null,
      providerLinks: [
        { providerId: 'spotify', url: 'https://open.spotify.com/track/1' },
      ],
      releaseType: null,
      totalTracks: null,
      credits: [
        {
          role: 'main_artist',
          label: 'Primary artist',
          entries: [
            {
              artistId: 'artist-tiesto',
              name: 'Tiësto',
              handle: null,
              role: 'main_artist',
              position: 0,
            },
          ],
        },
      ],
      primaryArtists: [
        {
          artistId: 'artist-tiesto',
          name: 'Tiësto',
          handle: null,
          role: 'main_artist',
          position: 0,
          isPrimary: true,
        },
      ],
      durationMs: 210000,
      isrc: 'USRC17607839',
      trackNumber: 1,
      releaseId: 'release-paradise',
      releaseSlug: 'a-town-called-paradise-deluxe',
      releaseTitle: 'A Town Called Paradise (Deluxe)',
    });

    const { default: TrackDeepLinkPage } = await import(
      '@/app/[username]/[slug]/[trackSlug]/page'
    );
    const node = await TrackDeepLinkPage({
      params: Promise.resolve({
        username: 'hello',
        slug: 'a-town-called-paradise-deluxe',
        trackSlug: 'red-lights',
      }),
    });

    function findJsonLd(element: unknown): string | null {
      if (!element || typeof element !== 'object') return null;
      const record = element as Record<string, unknown>;
      const props = record.props as Record<string, unknown> | undefined;
      if (
        record.type === 'script' &&
        (props?.type as string | undefined) === 'application/ld+json' &&
        props
      ) {
        return String(props.children);
      }
      const children = record.children ?? props?.children;
      if (Array.isArray(children)) {
        for (const child of children) {
          const found = findJsonLd(child);
          if (found) return found;
        }
      }
      return null;
    }

    const jsonLd = findJsonLd(node);
    expect(jsonLd).toBeTruthy();
    const graph = JSON.parse(jsonLd as string)['@graph'] as Record<
      string,
      unknown
    >[];
    const musicSchema = graph.find(item => item['@type'] === 'MusicRecording');
    expect(musicSchema).toBeDefined();
    // The track route passes its own accepted credits: Tiësto, not owner hello.
    expect(musicSchema?.byArtist).toEqual({
      '@type': ['MusicGroup', 'Person'],
      name: 'Tiësto',
    });
  });
});
