/**
 * Discovery's free sources beyond Apple Music and Deezer (JOV-18073): the
 * services MusicBrainz lists on the recording that owns an ISRC, and Spotify by
 * ISRC for releases the Spotify import never sees.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Apple Music provider (MusicKit)
const mockIsAppleMusicAvailable = vi.fn(() => true);
const mockMusicKitLookupByIsrc = vi.fn();
const mockGetAlbum = vi.fn();

vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => ({
  isAppleMusicAvailable: () => mockIsAppleMusicAvailable(),
  MAX_ISRC_BATCH_SIZE: 25,
  AppleMusicError: class extends Error {},
  bulkLookupByIsrc: async (ids: string[]) =>
    new Map(
      await Promise.all(
        ids.map(async id => [id, await mockMusicKitLookupByIsrc(id)] as const)
      )
    ),
  getAlbum: (...args: unknown[]) => mockGetAlbum(...args),
}));

// MusicFetch
const mockIsMusicfetchAvailable = vi.fn(() => true);
const mockMusicfetchLookupByIsrc = vi.fn();

vi.mock('@/lib/discography/musicfetch', () => ({
  isMusicfetchAvailable: () => mockIsMusicfetchAvailable(),
  lookupByIsrc: (...args: unknown[]) => mockMusicfetchLookupByIsrc(...args),
}));

const mockUrlRelsForIsrc = vi.fn();

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzRecordingUrlRels: (...args: unknown[]) =>
    mockUrlRelsForIsrc(...args),
}));

// Provider links (iTunes fallback, Deezer, buildSearchUrl)
const mockLookupAppleMusicByIsrc = vi.fn();
const mockLookupDeezerByIsrc = vi.fn();
const mockLookupSpotifyByIsrc = vi.fn();
const mockBuildSearchUrl = vi.fn(
  (provider: string, _track: unknown, _opts?: unknown) =>
    `https://search.example.com/${provider}`
);

vi.mock('@/lib/discography/provider-links', () => ({
  lookupAppleMusicByIsrc: (...args: unknown[]) =>
    mockLookupAppleMusicByIsrc(...args),
  lookupDeezerByIsrc: (...args: unknown[]) => mockLookupDeezerByIsrc(...args),
  lookupSpotifyByIsrc: (...args: unknown[]) => mockLookupSpotifyByIsrc(...args),
  buildSearchUrl: (provider: string, track: unknown, opts?: unknown) =>
    mockBuildSearchUrl(provider, track, opts),
}));

const mockProcessProviderRecordingArtistCredits = vi
  .fn()
  .mockResolvedValue(true);
const mockInvalidateSmartLinkContentCache = vi.fn();

vi.mock('@/lib/discography/artist-queries', () => ({
  processProviderRecordingArtistCredits: (...args: unknown[]) =>
    mockProcessProviderRecordingArtistCredits(...args),
}));

vi.mock('@/lib/cache/releases', () => ({
  invalidateSmartLinkContentCache: (...args: unknown[]) =>
    mockInvalidateSmartLinkContentCache(...args),
}));

// Queries
const mockGetTracksForRelease = vi.fn();
const mockUpsertProviderLink = vi.fn().mockResolvedValue({ id: 'link-1' });
const mockGetReleaseById = vi.fn();
const mockUpdateRecordingPreviewByIsrc = vi.fn().mockResolvedValue(false);
const mockSetRecordingPreviewResolutionByIsrc = vi
  .fn()
  .mockResolvedValue(false);

vi.mock('@/lib/discography/queries', () => ({
  upsertProviderLink: (...args: unknown[]) => mockUpsertProviderLink(...args),
  getReleaseById: (...args: unknown[]) => mockGetReleaseById(...args),
  updateRecordingPreviewByIsrc: (...args: unknown[]) =>
    mockUpdateRecordingPreviewByIsrc(...args),
  setRecordingPreviewResolutionByIsrc: (...args: unknown[]) =>
    mockSetRecordingPreviewResolutionByIsrc(...args),
}));

vi.mock('@/lib/discography/discovery-tracks', () => ({
  getDiscoveryTracksForRelease: (...args: unknown[]) =>
    mockGetTracksForRelease(...args),
  saveDiscoveryTrackLyrics: vi.fn().mockResolvedValue(undefined),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTrack(overrides: Record<string, unknown> = {}) {
  return {
    id: 'track-1',
    releaseId: 'release-1',
    creatorProfileId: 'profile-1',
    title: 'Anti-Hero',
    slug: 'anti-hero',
    trackNumber: 1,
    discNumber: 1,
    durationMs: 200_000,
    isExplicit: false,
    isrc: 'USUM72212345',
    previewUrl: null,
    sourceType: 'ingested' as const,
    metadata: {},
    ...overrides,
  };
}

function makeRelease(overrides: Record<string, unknown> = {}) {
  return {
    id: 'release-1',
    creatorProfileId: 'profile-1',
    title: 'Midnights',
    slug: 'midnights',
    releaseType: 'album',
    releaseDate: null,
    label: 'Republic',
    upc: '00602445790128',
    totalTracks: 13,
    isExplicit: false,
    artworkUrl: 'https://example.com/art.jpg',
    spotifyPopularity: 95,
    sourceType: 'ingested' as const,
    metadata: {
      spotifyId: 'spotify-album-1',
      spotifyArtists: [{ id: 'artist-1', name: 'Taylor Swift' }],
    },
    providerLinks: [],
    ...overrides,
  };
}

type SavedLink = {
  providerId: string;
  url: string;
  metadata: { discoveredFrom: string };
};

const relation = (url: string) => ({
  type: 'free streaming',
  url: { resource: url },
});

function savedMusicBrainzLinks() {
  return mockUpsertProviderLink.mock.calls
    .map(call => call[0] as SavedLink)
    .filter(link => link.metadata.discoveredFrom === 'musicbrainz_url_rel')
    .map(link => [link.providerId, link.url]);
}

describe('discovery: MusicBrainz recording links', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Defaults: everything available but returns null
    mockIsAppleMusicAvailable.mockReturnValue(true);
    mockMusicKitLookupByIsrc.mockResolvedValue(null);
    mockGetAlbum.mockResolvedValue(null);
    mockIsMusicfetchAvailable.mockReturnValue(true);
    mockMusicfetchLookupByIsrc.mockResolvedValue(null);
    mockLookupAppleMusicByIsrc.mockResolvedValue(null);
    mockLookupDeezerByIsrc.mockResolvedValue(null);
    mockLookupSpotifyByIsrc.mockResolvedValue(null);
    mockGetTracksForRelease.mockResolvedValue([makeTrack()]);
    mockUpsertProviderLink.mockResolvedValue({ id: 'link-1' });
    mockGetReleaseById.mockResolvedValue(makeRelease());
    mockUpdateRecordingPreviewByIsrc.mockResolvedValue(false);
    mockSetRecordingPreviewResolutionByIsrc.mockResolvedValue(false);
    mockBuildSearchUrl.mockImplementation(
      (provider: string) => `https://search.example.com/${provider}`
    );
    mockProcessProviderRecordingArtistCredits.mockResolvedValue(true);
    mockUrlRelsForIsrc.mockResolvedValue([]);
  });
  it('saves the services MusicBrainz lists on the recording when Musicfetch is off (Never Say A Word)', async () => {
    mockIsMusicfetchAvailable.mockReturnValue(false);
    mockGetTracksForRelease.mockResolvedValue([
      makeTrack({ title: 'Never Say A Word', isrc: 'QM4TX2430739' }),
    ]);
    mockUrlRelsForIsrc.mockResolvedValue([
      relation('https://open.spotify.com/track/4q3AmpMI83wv5zHJYyXQsH'),
      relation('https://music.youtube.com/watch?v=bWPH1mjpeqg'),
      relation('https://www.amazon.com/gp/product/B0D3HW68KN'),
      relation(
        'https://www.pandora.com/artist/tim-white/never-say-a-word/never-say-a-word/TR9bx5wp3zJdg7g'
      ),
      relation('https://example.com/not-a-streaming-service'),
    ]);
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    const result = await discoverLinksForRelease('release-1', [
      'spotify',
      'apple_music',
      'deezer',
    ]);
    expect(mockUrlRelsForIsrc).toHaveBeenCalledWith(
      'QM4TX2430739',
      undefined,
      true
    );
    expect(savedMusicBrainzLinks()).toEqual([
      ['youtube_music', 'https://music.youtube.com/watch?v=bWPH1mjpeqg'],
      ['amazon', 'https://www.amazon.com/gp/product/B0D3HW68KN'],
      [
        'pandora',
        'https://www.pandora.com/artist/tim-white/never-say-a-word/never-say-a-word/TR9bx5wp3zJdg7g',
      ],
    ]);
    expect(result.discovered).toContainEqual({
      provider: 'youtube_music',
      url: 'https://music.youtube.com/watch?v=bWPH1mjpeqg',
      quality: 'canonical',
    });
  });

  it('keeps MusicBrainz links on an EP as review-only candidates (Save the Night)', async () => {
    mockIsMusicfetchAvailable.mockReturnValue(false);
    mockGetTracksForRelease.mockResolvedValue([
      makeTrack({ id: 'save', title: 'Save the Night', isrc: 'QMT671400030' }),
      makeTrack({ id: 'become', title: 'Become One', isrc: 'QMT671400035' }),
    ]);
    mockUrlRelsForIsrc.mockImplementation(async (isrc: string) =>
      isrc === 'QMT671400030'
        ? [relation('https://www.youtube.com/watch?v=voFV_hx-5bI')]
        : []
    );
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    const result = await discoverLinksForRelease('release-1');
    expect(savedMusicBrainzLinks()).toEqual([]);
    expect(result.recordingCandidates).toContainEqual({
      provider: 'youtube',
      url: 'https://www.youtube.com/watch?v=voFV_hx-5bI',
      quality: 'canonical',
    });
  });

  it('skips a service MusicBrainz lists with two different URLs on one recording', async () => {
    mockIsMusicfetchAvailable.mockReturnValue(false);
    mockUrlRelsForIsrc.mockResolvedValue([
      relation('https://www.youtube.com/watch?v=one'),
      relation('https://www.youtube.com/watch?v=two'),
      relation(
        'https://soundcloud.com/itstimwhite/tim-white-take-me-over-feat'
      ),
    ]);
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    await discoverLinksForRelease('release-1');
    expect(savedMusicBrainzLinks().map(([provider]) => provider)).toEqual([
      'soundcloud',
    ]);
  });

  it('keeps the Musicfetch link when both sources know the service', async () => {
    mockMusicfetchLookupByIsrc.mockResolvedValue({
      links: { tidal: 'https://tidal.com/browse/track/1' },
      raw: { isrc: 'USUM72212345' },
    });
    mockUrlRelsForIsrc.mockResolvedValue([
      relation('https://tidal.com/browse/track/2'),
    ]);
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    await discoverLinksForRelease('release-1');
    const tidal = mockUpsertProviderLink.mock.calls
      .map(call => call[0] as SavedLink)
      .filter(link => link.providerId === 'tidal');
    expect(tidal).toEqual([
      expect.objectContaining({ url: 'https://tidal.com/browse/track/1' }),
    ]);
  });

  it('records a MusicBrainz failure without losing other links', async () => {
    mockLookupDeezerByIsrc.mockResolvedValue({
      url: 'https://www.deezer.com/track/1',
      trackId: '1',
      albumUrl: null,
      albumId: null,
      previewUrl: null,
    });
    mockUrlRelsForIsrc.mockRejectedValue(new Error('Rate limit exceeded'));
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    const result = await discoverLinksForRelease('release-1');
    expect(result.errors).toContain(
      'MusicBrainz lookup failed: Rate limit exceeded'
    );
    expect(result.discovered).toContainEqual(
      expect.objectContaining({ provider: 'deezer' })
    );
  });
});

describe('discovery: Spotify by ISRC', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Defaults: everything available but returns null
    mockIsAppleMusicAvailable.mockReturnValue(true);
    mockMusicKitLookupByIsrc.mockResolvedValue(null);
    mockGetAlbum.mockResolvedValue(null);
    mockIsMusicfetchAvailable.mockReturnValue(true);
    mockMusicfetchLookupByIsrc.mockResolvedValue(null);
    mockLookupAppleMusicByIsrc.mockResolvedValue(null);
    mockLookupDeezerByIsrc.mockResolvedValue(null);
    mockLookupSpotifyByIsrc.mockResolvedValue(null);
    mockGetTracksForRelease.mockResolvedValue([makeTrack()]);
    mockUpsertProviderLink.mockResolvedValue({ id: 'link-1' });
    mockGetReleaseById.mockResolvedValue(makeRelease());
    mockUpdateRecordingPreviewByIsrc.mockResolvedValue(false);
    mockSetRecordingPreviewResolutionByIsrc.mockResolvedValue(false);
    mockBuildSearchUrl.mockImplementation(
      (provider: string) => `https://search.example.com/${provider}`
    );
    mockProcessProviderRecordingArtistCredits.mockResolvedValue(true);
    mockUrlRelsForIsrc.mockResolvedValue([]);
  });
  it("links Spotify by ISRC for an Apple-only release (Don't Let Go)", async () => {
    mockGetTracksForRelease.mockResolvedValue([
      makeTrack({ title: "Don't Let Go", isrc: 'QZ5FN1740492' }),
    ]);
    mockLookupSpotifyByIsrc.mockResolvedValue({
      url: 'https://open.spotify.com/track/dontletgo',
      trackId: 'dontletgo',
      previewUrl: null,
    });
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    const result = await discoverLinksForRelease('release-1', ['apple_music']);
    expect(mockUpsertProviderLink).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'spotify',
        url: 'https://open.spotify.com/track/dontletgo',
        externalId: 'dontletgo',
        metadata: expect.objectContaining({
          discoveredFrom: 'spotify_isrc',
          isrc: 'QZ5FN1740492',
        }),
      })
    );
    expect(result.discovered).toContainEqual({
      provider: 'spotify',
      url: 'https://open.spotify.com/track/dontletgo',
      quality: 'canonical',
    });
  });

  it('leaves an existing Spotify link alone', async () => {
    mockLookupSpotifyByIsrc.mockResolvedValue({
      url: 'https://open.spotify.com/track/other',
      trackId: 'other',
      previewUrl: null,
    });
    const { discoverLinksForRelease } = await import(
      '@/lib/discography/discovery'
    );
    await discoverLinksForRelease('release-1', ['spotify']);
    expect(
      mockUpsertProviderLink.mock.calls.some(
        call => (call[0] as SavedLink).providerId === 'spotify'
      )
    ).toBe(false);
  });
});
