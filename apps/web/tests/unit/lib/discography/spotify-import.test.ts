import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  discogRecordings,
  discogReleaseTracks,
  discogTracks,
} from '@/lib/db/schema/content';
import { generateUniqueSlug } from '@/lib/discography/slug';
import * as sharedWorks from '@/lib/works/shared-works.server';

function createSelectChain(rows: unknown[]) {
  return {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(rows),
    then: (
      resolve: (value: unknown[]) => unknown,
      reject?: (error: unknown) => unknown
    ) => Promise.resolve(rows).then(resolve, reject),
  };
}

const mockDbUpdateWhere = vi.fn().mockResolvedValue([]);
const mockDbUpdateSet = vi.fn().mockReturnValue({ where: mockDbUpdateWhere });
const mockDbUpdate = vi.fn().mockReturnValue({ set: mockDbUpdateSet });

vi.mock('@sentry/nextjs', async importOriginal => {
  const actual = await importOriginal<typeof import('@sentry/nextjs')>();

  return {
    ...actual,
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    addBreadcrumb: vi.fn(),
    captureRouterTransitionStart: vi.fn(),
    breadcrumbsIntegration: vi.fn(),
    getClient: vi.fn(() => undefined),
    startSpan: vi.fn((_, callback) => callback({ setAttribute: vi.fn() })),
  };
});

vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn().mockImplementation(() => createSelectChain([])),
    update: mockDbUpdate,
  },
}));

const mockResolveIngestOwnership = vi.fn();
vi.spyOn(sharedWorks, 'resolveIngestOwnership').mockImplementation(
  mockResolveIngestOwnership
);
vi.spyOn(sharedWorks, 'reserveWorkIdentities').mockResolvedValue({
  status: 'ours',
});
vi.spyOn(sharedWorks, 'bindWorkIdentities').mockResolvedValue(1);

const mockGetSpotifyArtistAlbums = vi
  .fn()
  .mockResolvedValue({ albums: [], total: 0, complete: true });
const mockGetSpotifyAlbums = vi.fn().mockResolvedValue([]);
const mockGetSpotifyTracks = vi.fn().mockResolvedValue([]);
const mockSafeParse = vi.fn((id: unknown) => ({
  success: typeof id === 'string' && id.length > 0,
}));
const mockGetBestSpotifyImage = vi
  .fn()
  .mockReturnValue('https://example.com/image.jpg');
const mockUpsertRelease = vi.fn().mockResolvedValue({ id: 'release-1' });
const mockUpsertRecording = vi.fn().mockResolvedValue({ id: 'recording-1' });
const mockUpsertReleaseTrack = vi
  .fn()
  .mockResolvedValue({ id: 'release-track-1' });
const mockReconcileCreditedArtistProfiles = vi.fn().mockResolvedValue({
  candidates: 0,
  conflicted: 0,
  created: 0,
  deferred: false,
  metadataUnavailable: 0,
  reused: 0,
});
const mockCaptureWarning = vi.fn().mockResolvedValue(undefined);
const mockEnsureImportedReleasePublishedByDefault = vi
  .fn()
  .mockResolvedValue(undefined);

vi.mock('@/lib/spotify', () => ({
  getSpotifyArtistAlbums: mockGetSpotifyArtistAlbums,
  getSpotifyAlbums: mockGetSpotifyAlbums,
  getSpotifyTracks: mockGetSpotifyTracks,
  buildSpotifyAlbumUrl: vi.fn(
    (id: string) => `https://open.spotify.com/album/${id}`
  ),
  buildSpotifyTrackUrl: vi.fn(
    (id: string) => `https://open.spotify.com/track/${id}`
  ),
  getBestSpotifyImage: mockGetBestSpotifyImage,
  parseSpotifyReleaseDate: vi.fn().mockReturnValue(new Date('2024-01-01')),
}));

vi.mock('@/lib/spotify/sanitize', () => ({
  sanitizeImageUrl: vi.fn((url: string) => url),
  sanitizeName: vi.fn((name: string) => name),
  sanitizeText: vi.fn((text: string) => text),
}));

vi.mock('@/lib/validation/schemas/spotify', () => ({
  spotifyArtistIdSchema: {
    safeParse: mockSafeParse,
  },
}));

vi.mock('@/lib/discography/queries', () => ({
  getReleasesForProfile: vi.fn().mockResolvedValue([]),
  syncProfileGenresFromReleases: vi.fn().mockResolvedValue(undefined),
  upsertProviderLink: vi.fn().mockResolvedValue({ id: 'link-1' }),
  upsertRelease: mockUpsertRelease,
  upsertRecording: mockUpsertRecording,
  upsertReleaseTrack: mockUpsertReleaseTrack,
}));

vi.mock('@/lib/discography/slug', () => ({
  generateUniqueSlug: vi.fn().mockResolvedValue('test-slug'),
}));

vi.mock('@/lib/discography/artist-parser', () => ({
  parseArtistCredits: vi.fn().mockReturnValue([]),
  parseMainArtists: vi.fn().mockReturnValue([]),
}));

vi.mock('@/lib/discography/artist-queries', () => ({
  processReleaseArtistCredits: vi.fn().mockResolvedValue(undefined),
  processRecordingArtistCredits: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/discography/discovery', () => ({
  prepareCatalogDiscovery: async (rows: unknown[]) => rows.map(() => vi.fn()),
}));

vi.mock('@/lib/discography/collaborator-profile-reconciliation', () => ({
  reconcileCreditedArtistProfiles: mockReconcileCreditedArtistProfiles,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: mockCaptureWarning,
}));

vi.mock('@/lib/library/approval-status.server', () => ({
  ensureImportedReleasePublishedByDefault:
    mockEnsureImportedReleasePublishedByDefault,
}));

let testDb: typeof import('@/lib/db')['db'];

describe('spotify-import', () => {
  beforeEach(async () => {
    testDb = (await import('@/lib/db')).db;
    vi.clearAllMocks();
    mockResolveIngestOwnership
      .mockReset()
      .mockResolvedValue({ kind: 'create' });
    vi.mocked(testDb.select).mockReset();
    vi.mocked(testDb.select).mockImplementation(
      () => createSelectChain([]) as never
    );
    vi.mocked(generateUniqueSlug).mockReset();
    vi.mocked(generateUniqueSlug).mockResolvedValue('test-slug');
    const { parseArtistCredits } = await import(
      '@/lib/discography/artist-parser'
    );
    vi.mocked(parseArtistCredits).mockReset().mockReturnValue([]);
    const { processRecordingArtistCredits } = await import(
      '@/lib/discography/artist-queries'
    );
    vi.mocked(processRecordingArtistCredits).mockReset().mockResolvedValue([]);
    mockGetSpotifyArtistAlbums.mockResolvedValue({
      albums: [],
      total: 0,
      complete: true,
    });
    mockGetSpotifyAlbums.mockResolvedValue([]);
    mockGetSpotifyTracks.mockResolvedValue([]);
    mockGetBestSpotifyImage.mockReturnValue('https://example.com/image.jpg');
    mockUpsertRelease.mockResolvedValue({ id: 'release-1' });
    mockUpsertRecording.mockResolvedValue({ id: 'recording-1' });
    mockUpsertReleaseTrack.mockResolvedValue({ id: 'release-track-1' });
    mockReconcileCreditedArtistProfiles.mockResolvedValue({
      candidates: 0,
      conflicted: 0,
      created: 0,
      deferred: false,
      metadataUnavailable: 0,
      reused: 0,
    });
    mockCaptureWarning.mockResolvedValue(undefined);
    mockEnsureImportedReleasePublishedByDefault.mockResolvedValue(undefined);
    mockDbUpdate.mockReturnValue({ set: mockDbUpdateSet });
    mockDbUpdateSet.mockReturnValue({ where: mockDbUpdateWhere });
    mockDbUpdateWhere.mockResolvedValue([]);
    mockSafeParse.mockImplementation((id: unknown) => ({
      success: typeof id === 'string' && id.length > 0,
    }));
  });

  describe('importReleasesFromSpotify', () => {
    it('should return error for invalid Spotify artist ID', async () => {
      mockSafeParse.mockReturnValueOnce({ success: false });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        'profile-123',
        'invalid-id'
      );

      expect(result.success).toBe(false);
      expect(result.errors).toContain('Invalid Spotify artist ID format');
    });

    it('should return error for invalid creator profile ID', async () => {
      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        '',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      expect(result.success).toBe(false);
      expect(result.errors).toContain('Invalid creator profile ID');
    });

    it('should return success with empty releases when artist has no albums', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [],
        total: 0,
        complete: true,
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      expect(result.success).toBe(true);
      expect(result.imported).toBe(0);
      expect(mockReconcileCreditedArtistProfiles).toHaveBeenCalledWith(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );
    });

    it('does not treat an incomplete empty catalog as a clean import', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [],
        total: 12,
        complete: false,
        issue: 'Spotify artist album pagination stopped early',
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );
      const result = await importReleasesFromSpotify(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      expect(result).toMatchObject({
        success: false,
        imported: 0,
        updated: 0,
        failed: 0,
        total: 12,
      });
      expect(result.errors[0]).toContain('0 of 12 albums observed');
      expect(result.errors[0]).toContain('pagination stopped early');
      expect(mockReconcileCreditedArtistProfiles).not.toHaveBeenCalled();
      expect(mockUpsertRelease).not.toHaveBeenCalled();
      expect(mockUpsertRecording).not.toHaveBeenCalled();
      expect(mockDbUpdate).not.toHaveBeenCalled();
    });

    it('keeps catalog import available and reports reconciliation failures', async () => {
      const reconciliationError = new Error('identity conflict');
      mockReconcileCreditedArtistProfiles.mockRejectedValueOnce(
        reconciliationError
      );

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      expect(result.success).toBe(true);
      expect(mockCaptureWarning).toHaveBeenCalledWith(
        'Credited artist profile reconciliation could not complete',
        reconciliationError,
        { source: 'spotify_import', creatorProfileId: 'profile-123' }
      );
    });

    it('imports a recent Spotify release through the existing ingested-release writer', async () => {
      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );
      const { parseSpotifyReleaseDate } = await import('@/lib/spotify');
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'new-album',
            name: 'New single',
            album_type: 'single',
            total_tracks: 1,
            release_date: '2026-10-30',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Test Artist' }],
            images: [],
          },
          {
            id: 'old-album',
            release_date: '2024-01-01',
            release_date_precision: 'day',
          },
        ],
        total: 2,
        complete: true,
      });

      await vi.mocked(parseSpotifyReleaseDate).withImplementation(
        date => new Date(date),
        async () => {
          const result = await importReleasesFromSpotify(
            'profile-123',
            '6Ghvu1VvMGScGpOUJBAHNH',
            {
              releaseDateFrom: new Date('2026-10-27T12:00:00Z'),
              discoverLinks: false,
            }
          );
          expect(result).toMatchObject({
            success: true,
            imported: 1,
            total: 1,
          });
        }
      );
      expect(mockUpsertRelease).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          title: 'New single',
          releaseDate: new Date('2026-10-30'),
          sourceType: 'ingested',
        })
      );
      expect(mockDbUpdateSet).not.toHaveBeenCalledWith(
        expect.objectContaining({ settings: expect.anything() })
      );
    });

    it('should truncate releases when exceeding max limit', async () => {
      const manyAlbums = Array.from({ length: 250 }, (_, i) => ({
        id: `album-${i}`,
        name: `Album ${i}`,
        album_type: 'album',
        total_tracks: 10,
        release_date: '2024-01-01',
        release_date_precision: 'day',
        artists: [{ id: 'artist-1', name: 'Test Artist' }],
        images: [],
      }));
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: manyAlbums,
        total: manyAlbums.length,
        complete: true,
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      // Should truncate to 200 (MAX_RELEASES_PER_IMPORT)
      expect(result.imported).toBeLessThanOrEqual(200);
    });
  });

  describe('getSpotifyArtistIdForProfile', () => {
    it('should return null when profile has no Spotify ID', async () => {
      const { getSpotifyArtistIdForProfile } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await getSpotifyArtistIdForProfile('profile-123');

      expect(result).toBeNull();
    });
  });

  describe('syncReleasesFromSpotify', () => {
    it('should return error when no Spotify artist is connected', async () => {
      const { syncReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await syncReleasesFromSpotify('profile-123');

      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain('No Spotify artist connected');
    });
  });

  describe('SpotifyImportResult structure', () => {
    it('should have correct structure on success', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [],
        total: 0,
        complete: true,
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      expect(result).toMatchObject({
        success: expect.any(Boolean),
        imported: expect.any(Number),
        updated: expect.any(Number),
        failed: expect.any(Number),
        releases: expect.any(Array),
        errors: expect.any(Array),
      });
    });

    it('should have correct structure on validation failure', async () => {
      mockSafeParse.mockReturnValueOnce({ success: false });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify('profile-123', 'bad-id');

      expect(result.success).toBe(false);
      expect(result.imported).toBe(0);
      expect(result.failed).toBe(0);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe('import options', () => {
    it('should use default options when none provided', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [],
        total: 0,
        complete: true,
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockGetSpotifyArtistAlbums).toHaveBeenCalledWith(
        '6Ghvu1VvMGScGpOUJBAHNH',
        expect.objectContaining({
          includeGroups: ['album', 'single', 'compilation'],
          market: 'US',
        })
      );
    });

    it('should respect custom includeGroups option', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [],
        total: 0,
        complete: true,
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH', {
        includeGroups: ['single'],
      });

      expect(mockGetSpotifyArtistAlbums).toHaveBeenCalledWith(
        '6Ghvu1VvMGScGpOUJBAHNH',
        expect.objectContaining({
          includeGroups: ['single'],
        })
      );
    });

    it('should respect custom market option', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [],
        total: 0,
        complete: true,
      });

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH', {
        market: 'GB',
      });

      expect(mockGetSpotifyArtistAlbums).toHaveBeenCalledWith(
        '6Ghvu1VvMGScGpOUJBAHNH',
        expect.objectContaining({
          market: 'GB',
        })
      );
    });
  });

  describe('release metadata precedence', () => {
    it.each([
      { recordingCacheHit: false, repeated: 'none', missingIsrc: false },
      { recordingCacheHit: true, repeated: 'none', missingIsrc: false },
      { recordingCacheHit: false, repeated: 'track', missingIsrc: false },
      { recordingCacheHit: false, repeated: 'disc', missingIsrc: false },
      { recordingCacheHit: false, repeated: 'none', missingIsrc: true },
      {
        recordingCacheHit: false,
        repeated: 'none',
        missingIsrc: false,
        fresh: true,
      },
      {
        recordingCacheHit: false,
        repeated: 'none',
        missingIsrc: false,
        retryCredits: true,
      },
      {
        recordingCacheHit: true,
        repeated: 'none',
        missingIsrc: false,
        fresh: true,
      },
      {
        recordingCacheHit: false,
        repeated: 'none',
        missingIsrc: false,
        fresh: true,
        legacy: true,
      },
      {
        recordingCacheHit: true,
        repeated: 'none',
        missingIsrc: false,
        misplaced: true,
      },
      {
        recordingCacheHit: false,
        repeated: 'none',
        missingIsrc: false,
        queryFailure: true,
      },
    ])(
      'preserves saved occurrence URLs over regenerated/canonical slugs (%j)',
      async ({
        recordingCacheHit,
        repeated,
        missingIsrc,
        fresh,
        retryCredits,
        legacy,
        misplaced,
        queryFailure,
      }) => {
        const credits = [
          {
            name: 'Tim White',
            spotifyId: 'artist-1',
            role: 'main_artist' as const,
            position: 0,
            isPrimary: true,
            joinPhrase: null,
          },
        ];
        const { parseArtistCredits } = await import(
          '@/lib/discography/artist-parser'
        );
        vi.mocked(parseArtistCredits).mockReturnValue(credits);
        const { processRecordingArtistCredits } = await import(
          '@/lib/discography/artist-queries'
        );
        if (retryCredits)
          vi.mocked(processRecordingArtistCredits).mockRejectedValueOnce(
            new Error('interrupted credit import')
          );
        const track = {
          id: 'alternate-track',
          name: 'Take Me Over',
          track_number: 1,
          disc_number: 1,
          duration_ms: 232066,
          explicit: false,
          uri: 'spotify:track:alternate-track',
          preview_url: null,
          external_urls: {
            spotify: 'https://open.spotify.com/track/alternate-track',
          },
          external_ids: missingIsrc ? {} : { isrc: 'QMT671400004' },
          artists: [{ id: 'artist-1', name: 'Tim White' }],
        };
        const tracks =
          repeated !== 'none'
            ? [
                track,
                {
                  ...track,
                  track_number: repeated === 'track' ? 2 : 1,
                  disc_number: repeated === 'disc' ? 2 : 1,
                },
              ]
            : [track];
        const album = {
          id: 'alternate-album',
          name: 'Alternate Release',
          album_type: 'single' as const,
          total_tracks: tracks.length,
          release_date: '2014-05-01',
          release_date_precision: 'day' as const,
          artists: track.artists,
          images: [],
          uri: 'spotify:album:alternate-album',
          external_urls: {
            spotify: 'https://open.spotify.com/album/alternate-album',
          },
        };
        mockGetSpotifyArtistAlbums.mockResolvedValue({
          albums: [album],
          total: 1,
          complete: true,
        });
        mockGetSpotifyAlbums.mockResolvedValue([
          {
            ...album,
            tracks: { items: tracks, total: tracks.length, next: null },
            label: 'Test Label',
            popularity: 20,
            copyrights: [],
            external_ids: {},
          },
        ]);
        mockGetSpotifyTracks.mockResolvedValue([track]);
        mockUpsertRecording.mockResolvedValue({
          id: missingIsrc
            ? 'unrelated-recording-at-occurrence-slug'
            : 'canonical-recording',
        });
        // Another same-title recording has claimed the suffix since this
        // occurrence was saved. Regenerating would break its existing URL.
        vi.mocked(generateUniqueSlug).mockImplementation(
          async (_profile, _title, type) =>
            type === 'track' ? 'take-me-over-3' : 'alternate-release'
        );
        const occurrenceRows = [
          {
            id: 'canonical-recording',
            slug: 'take-me-over-2',
            spotifyTrackId: track.id,
            discNumber: 1,
            trackNumber: 1,
          },
        ];
        if (repeated !== 'none')
          occurrenceRows.push({
            ...occurrenceRows[0],
            slug: 'take-me-over-4',
            trackNumber: repeated === 'track' ? 2 : 1,
            discNumber: repeated === 'disc' ? 2 : 1,
          });
        const occurrence = createSelectChain(fresh ? [] : occurrenceRows);
        if (misplaced) occurrenceRows[0].discNumber = 2;
        if (queryFailure)
          vi.spyOn(occurrence, 'then').mockImplementationOnce(
            async (_resolve, reject) => {
              const error = new Error('appearance lookup unavailable');
              if (!reject) throw error;
              return reject(error);
            }
          );
        const recording = createSelectChain(
          recordingCacheHit
            ? [
                {
                  id: 'canonical-recording',
                  slug: 'take-me-over',
                  spotifyTrackId: track.id,
                },
              ]
            : []
        );
        vi.mocked(testDb.select).mockImplementation(() => {
          const query = createSelectChain([]);
          query.from.mockImplementation(table => {
            if (table === discogReleaseTracks) return occurrence;
            if (table === discogRecordings) return recording;
            if (table === discogTracks && legacy)
              return createSelectChain([
                {
                  id: 'legacy-track',
                  slug: 'legacy-saved-slug',
                  spotifyTrackId: track.id,
                },
              ]);
            return query;
          });
          return query as never;
        });

        const { importReleasesFromSpotify } = await import(
          '@/lib/discography/spotify-import'
        );
        let result = await importReleasesFromSpotify(
          'profile-123',
          '6Ghvu1VvMGScGpOUJBAHNH'
        );
        if (retryCredits) {
          expect(result.failed).toBe(1);
          expect(result.errors.join(' ')).toContain(
            'interrupted credit import'
          );
          result = await importReleasesFromSpotify(
            'profile-123',
            '6Ghvu1VvMGScGpOUJBAHNH'
          );
          expect(processRecordingArtistCredits).toHaveBeenCalledTimes(2);
        }
        if (queryFailure) {
          expect(result.failed).toBe(1);
          expect(result.errors.join(' ')).toContain(
            'appearance lookup unavailable'
          );
          expect(mockUpsertRecording).not.toHaveBeenCalled();
          expect(mockUpsertReleaseTrack).not.toHaveBeenCalled();
          result = await importReleasesFromSpotify(
            'profile-123',
            '6Ghvu1VvMGScGpOUJBAHNH'
          );
        }

        expect(result.imported).toBe(1);
        expect(mockUpsertReleaseTrack).toHaveBeenCalledWith(
          expect.objectContaining({
            releaseId: 'release-1',
            recordingId: 'canonical-recording',
            slug:
              fresh || misplaced
                ? recordingCacheHit
                  ? 'take-me-over'
                  : legacy
                    ? 'legacy-saved-slug'
                    : 'take-me-over-3'
                : 'take-me-over-2',
            metadata: { spotifyId: track.id },
          })
        );
        if (repeated !== 'none')
          expect(mockUpsertReleaseTrack).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
              slug: 'take-me-over-4',
              trackNumber: repeated === 'track' ? 2 : 1,
              discNumber: repeated === 'disc' ? 2 : 1,
            })
          );
        expect(
          vi
            .mocked(generateUniqueSlug)
            .mock.calls.some(call => call[2] === 'track')
        ).toBe(!!(fresh || misplaced) && !recordingCacheHit && !legacy);
        if (fresh || misplaced)
          expect(mockUpsertRecording).toHaveBeenCalledTimes(1);
        else expect(mockUpsertRecording).not.toHaveBeenCalled();
        expect(processRecordingArtistCredits).toHaveBeenCalledWith(
          'canonical-recording',
          credits,
          {
            deleteExisting: false,
            sourceType: 'ingested',
            provider: 'spotify',
            sourceEntityId: track.id,
          }
        );
        const query = new PgDialect().sqlToQuery(
          occurrence.where.mock.calls[0][0]
        );
        expect(query.params).toEqual([
          'profile-123',
          'profile-123',
          'release-1',
          track.id,
        ]);
        expect(query.sql).toContain('"creator_profile_id"');
        expect(query.sql).toContain('"release_id"');
        expect(query.sql).toContain(' and ');
      }
    );
    it.each(['create', 'shared', 'in_flight'])(
      'imports canonical Spotify editions only when ownership resolves to %s',
      async kind => {
        const baseAlbum = {
          name: 'All This Noise EP',
          album_type: 'album' as const,
          total_tracks: 4,
          release_date: '2024-01-01',
          release_date_precision: 'day' as const,
          artists: [{ id: 'artist-1', name: 'Artist Name' }],
          images: [],
        };
        const edition = (id: string) => ({
          ...baseAlbum,
          id,
          uri: `spotify:album:${id}`,
        });
        const sparseEdition = edition('album-us');
        const enrichedEdition = edition('album-gb');
        mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
          albums: [sparseEdition, enrichedEdition],
          total: 2,
          complete: true,
        });
        mockGetSpotifyAlbums.mockResolvedValueOnce([
          {
            ...enrichedEdition,
            tracks: { items: [], total: 0, next: null },
            copyrights: [],
            external_ids: { upc: '123456789012' },
            images: [
              { url: 'https://example.com/art.jpg', height: 640, width: 640 },
            ],
          },
        ]);
        mockResolveIngestOwnership.mockResolvedValueOnce({ kind });
        const { importReleasesFromSpotify } = await import(
          '@/lib/discography/spotify-import'
        );
        const result = await importReleasesFromSpotify(
          'profile-123',
          '6Ghvu1VvMGScGpOUJBAHNH'
        );
        expect(result).toMatchObject({
          total: 1,
          imported: Number(kind === 'create'),
          failed: 0,
          success: kind === 'create',
          sharedAlbums: Number(kind === 'shared'),
          inFlightAlbums: Number(kind === 'in_flight'),
        });
        expect(mockResolveIngestOwnership).toHaveBeenCalledWith(testDb, {
          profileId: 'profile-123',
          identities: [
            { kind: 'upc', value: '123456789012' },
            { kind: 'spotify_album', value: 'album-gb' },
          ],
        });
        expect(mockUpsertRelease).toHaveBeenCalledTimes(result.imported);
        if (kind === 'create') {
          expect(mockUpsertRelease).toHaveBeenCalledWith(
            expect.objectContaining({
              artworkUrl: 'https://example.com/image.jpg',
              upc: '123456789012',
              metadata: expect.objectContaining({ spotifyId: 'album-gb' }),
            })
          );
        }
      }
    );

    it('preserves imported metadata when marking an explicit release and publishes the first import', async () => {
      const album = {
        id: 'album-explicit',
        name: 'Explicit Release',
        album_type: 'single' as const,
        total_tracks: 1,
        release_date: '2024-01-01',
        release_date_precision: 'day' as const,
        artists: [{ id: 'artist-1', name: 'Artist Name' }],
        images: [
          {
            url: 'https://example.com/explicit.jpg',
            height: 640,
            width: 640,
          },
        ],
        uri: 'spotify:album:album-explicit',
        external_urls: {
          spotify: 'https://open.spotify.com/album/album-explicit',
        },
      };
      const track = {
        id: 'track-explicit',
        name: 'Explicit Track',
        track_number: 1,
        disc_number: 1,
        duration_ms: 180000,
        explicit: true,
        external_urls: {
          spotify: 'https://open.spotify.com/track/track-explicit',
        },
        uri: 'spotify:track:track-explicit',
        preview_url: null,
        external_ids: { isrc: 'USABC2412345' },
        artists: [{ id: 'artist-1', name: 'Artist Name' }],
      };

      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [album],
        total: 1,
        complete: true,
      });
      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          ...album,
          tracks: { items: [track], total: 1, next: null },
          label: 'Test Label',
          popularity: 30,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);
      mockGetSpotifyTracks.mockResolvedValueOnce([track]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      const result = await importReleasesFromSpotify(
        'profile-123',
        '6Ghvu1VvMGScGpOUJBAHNH'
      );

      expect(result.success).toBe(true);
      expect(mockUpsertRelease).toHaveBeenCalledTimes(1);
      expect(mockUpsertRelease).toHaveBeenCalledWith(
        expect.objectContaining({
          artworkUrl: 'https://example.com/image.jpg',
          releaseDate: new Date('2024-01-01'),
          metadata: expect.objectContaining({ spotifyId: 'album-explicit' }),
        })
      );
      expect(mockDbUpdateSet).toHaveBeenCalledWith(
        expect.objectContaining({ isExplicit: true })
      );
      expect(mockEnsureImportedReleasePublishedByDefault).toHaveBeenCalledWith({
        creatorProfileId: 'profile-123',
        releaseId: 'release-1',
      });
    });

    it('fetches full track metadata and persists valid ISRC from track endpoint', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'album-isrc',
            name: 'ISRC Release',
            album_type: 'single',
            total_tracks: 1,
            release_date: '2024-01-01',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Artist Name' }],
            images: [],
            uri: 'spotify:album:album-isrc',
            external_urls: {
              spotify: 'https://open.spotify.com/album/album-isrc',
            },
          },
        ],
        total: 1,
        complete: true,
      });

      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          id: 'album-isrc',
          name: 'ISRC Release',
          album_type: 'single',
          total_tracks: 1,
          release_date: '2024-01-01',
          release_date_precision: 'day',
          artists: [
            {
              id: 'artist-1',
              name: 'Artist Name',
              external_urls: {
                spotify: 'https://open.spotify.com/artist/artist-1',
              },
            },
          ],
          images: [],
          uri: 'spotify:album:album-isrc',
          external_urls: {
            spotify: 'https://open.spotify.com/album/album-isrc',
          },
          tracks: {
            items: [
              {
                id: 'track-1',
                name: 'Track 1',
                track_number: 1,
                disc_number: 1,
                duration_ms: 180000,
                explicit: false,
                external_urls: {
                  spotify: 'https://open.spotify.com/track/track-1',
                },
                uri: 'spotify:track:track-1',
                preview_url: null,
                artists: [{ id: 'artist-1', name: 'Artist Name' }],
              },
            ],
            total: 1,
            next: null,
          },
          label: 'Test Label',
          popularity: 30,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);

      mockGetSpotifyTracks.mockResolvedValueOnce([
        {
          id: 'track-1',
          name: 'Track 1',
          track_number: 1,
          disc_number: 1,
          duration_ms: 180000,
          explicit: false,
          external_urls: { spotify: 'https://open.spotify.com/track/track-1' },
          uri: 'spotify:track:track-1',
          preview_url: null,
          external_ids: { isrc: 'us-abc-24-12345' },
          artists: [{ id: 'artist-1', name: 'Artist Name' }],
        },
      ]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockGetSpotifyTracks).toHaveBeenCalledWith(['track-1'], 'US');
      expect(mockUpsertRecording).toHaveBeenCalledWith(
        expect.objectContaining({ isrc: 'USABC2412345' })
      );
    });

    it('stores spotify preview as audio fallback when available', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'album-preview',
            name: 'Preview Release',
            album_type: 'single',
            total_tracks: 1,
            release_date: '2024-01-01',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Artist Name' }],
            images: [],
            uri: 'spotify:album:album-preview',
            external_urls: {
              spotify: 'https://open.spotify.com/album/album-preview',
            },
          },
        ],
        total: 1,
        complete: true,
      });

      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          id: 'album-preview',
          name: 'Preview Release',
          album_type: 'single',
          total_tracks: 1,
          release_date: '2024-01-01',
          release_date_precision: 'day',
          artists: [
            {
              id: 'artist-1',
              name: 'Artist Name',
              external_urls: {
                spotify: 'https://open.spotify.com/artist/artist-1',
              },
            },
          ],
          images: [],
          uri: 'spotify:album:album-preview',
          external_urls: {
            spotify: 'https://open.spotify.com/album/album-preview',
          },
          tracks: {
            items: [
              {
                id: 'track-preview',
                name: 'Track Preview',
                track_number: 1,
                disc_number: 1,
                duration_ms: 180000,
                explicit: false,
                external_urls: {
                  spotify: 'https://open.spotify.com/track/track-preview',
                },
                uri: 'spotify:track:track-preview',
                preview_url: 'https://p.scdn.co/mp3-preview/abc123',
                artists: [{ id: 'artist-1', name: 'Artist Name' }],
              },
            ],
            total: 1,
            next: null,
          },
          label: 'Test Label',
          popularity: 30,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);

      mockGetSpotifyTracks.mockResolvedValueOnce([
        {
          id: 'track-preview',
          name: 'Track Preview',
          track_number: 1,
          disc_number: 1,
          duration_ms: 180000,
          explicit: false,
          external_urls: {
            spotify: 'https://open.spotify.com/track/track-preview',
          },
          uri: 'spotify:track:track-preview',
          preview_url: 'https://p.scdn.co/mp3-preview/abc123',
          external_ids: { isrc: 'USABC2412345' },
          artists: [{ id: 'artist-1', name: 'Artist Name' }],
        },
      ]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockUpsertRecording).toHaveBeenCalledWith(
        expect.objectContaining({
          previewUrl: 'https://p.scdn.co/mp3-preview/abc123',
          audioUrl: 'https://p.scdn.co/mp3-preview/abc123',
          audioFormat: 'mp3',
        })
      );
    });

    it('falls back to safe defaults when Spotify omits numeric track fields', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'album-missing-numbers',
            name: 'Missing Numbers Release',
            album_type: 'single',
            total_tracks: 1,
            release_date: '2024-01-01',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Artist Name' }],
            images: [],
            uri: 'spotify:album:album-missing-numbers',
            external_urls: {
              spotify: 'https://open.spotify.com/album/album-missing-numbers',
            },
          },
        ],
        total: 1,
        complete: true,
      });

      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          id: 'album-missing-numbers',
          name: 'Missing Numbers Release',
          album_type: 'single',
          total_tracks: 1,
          release_date: '2024-01-01',
          release_date_precision: 'day',
          artists: [
            {
              id: 'artist-1',
              name: 'Artist Name',
              external_urls: {
                spotify: 'https://open.spotify.com/artist/artist-1',
              },
            },
          ],
          images: [],
          uri: 'spotify:album:album-missing-numbers',
          external_urls: {
            spotify: 'https://open.spotify.com/album/album-missing-numbers',
          },
          tracks: {
            items: [
              {
                id: 'track-missing-numbers',
                name: 'Track Missing Numbers',
                explicit: false,
                external_urls: {
                  spotify:
                    'https://open.spotify.com/track/track-missing-numbers',
                },
                uri: 'spotify:track:track-missing-numbers',
                preview_url: null,
                artists: [{ id: 'artist-1', name: 'Artist Name' }],
              },
            ],
            total: 1,
            next: null,
          },
          label: 'Test Label',
          popularity: 30,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);

      mockGetSpotifyTracks.mockResolvedValueOnce([
        {
          id: 'track-missing-numbers',
          name: 'Track Missing Numbers',
          explicit: false,
          external_urls: {
            spotify: 'https://open.spotify.com/track/track-missing-numbers',
          },
          uri: 'spotify:track:track-missing-numbers',
          preview_url: null,
          external_ids: { isrc: 'USABC2412345' },
          artists: [{ id: 'artist-1', name: 'Artist Name' }],
        },
      ]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockUpsertRecording).toHaveBeenCalledWith(
        expect.objectContaining({
          durationMs: null,
        })
      );
      expect(mockUpsertReleaseTrack).toHaveBeenCalledWith(
        expect.objectContaining({
          trackNumber: 1,
          discNumber: 1,
        })
      );
    });

    it('drops malformed ISRC values from full track metadata', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'album-invalid-isrc',
            name: 'Bad ISRC Release',
            album_type: 'single',
            total_tracks: 1,
            release_date: '2024-01-01',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Artist Name' }],
            images: [],
            uri: 'spotify:album:album-invalid-isrc',
            external_urls: {
              spotify: 'https://open.spotify.com/album/album-invalid-isrc',
            },
          },
        ],
        total: 1,
        complete: true,
      });

      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          id: 'album-invalid-isrc',
          name: 'Bad ISRC Release',
          album_type: 'single',
          total_tracks: 1,
          release_date: '2024-01-01',
          release_date_precision: 'day',
          artists: [
            {
              id: 'artist-1',
              name: 'Artist Name',
              external_urls: {
                spotify: 'https://open.spotify.com/artist/artist-1',
              },
            },
          ],
          images: [],
          uri: 'spotify:album:album-invalid-isrc',
          external_urls: {
            spotify: 'https://open.spotify.com/album/album-invalid-isrc',
          },
          tracks: {
            items: [
              {
                id: 'track-1',
                name: 'Track 1',
                track_number: 1,
                disc_number: 1,
                duration_ms: 180000,
                explicit: false,
                external_urls: {
                  spotify: 'https://open.spotify.com/track/track-1',
                },
                uri: 'spotify:track:track-1',
                preview_url: null,
                artists: [{ id: 'artist-1', name: 'Artist Name' }],
              },
            ],
            total: 1,
            next: null,
          },
          label: 'Test Label',
          popularity: 30,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);

      mockGetSpotifyTracks.mockResolvedValueOnce([
        {
          id: 'track-1',
          name: 'Track 1',
          track_number: 1,
          disc_number: 1,
          duration_ms: 180000,
          explicit: false,
          external_urls: { spotify: 'https://open.spotify.com/track/track-1' },
          uri: 'spotify:track:track-1',
          preview_url: null,
          external_ids: { isrc: 'BAD' },
          artists: [{ id: 'artist-1', name: 'Artist Name' }],
        },
      ]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockUpsertRecording).toHaveBeenCalledWith(
        expect.objectContaining({ isrc: null })
      );
    });

    it('classifies EPs based on full album track count when summary album says single', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'album-ep',
            name: 'Great EP',
            album_type: 'single',
            total_tracks: 1,
            release_date: '2024-05-10',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Artist Name' }],
            images: [
              {
                url: 'https://summary.example/image.jpg',
                height: 300,
                width: 300,
              },
            ],
            uri: 'spotify:album:album-ep',
            external_urls: {
              spotify: 'https://open.spotify.com/album/album-ep',
            },
          },
        ],
        total: 1,
        complete: true,
      });

      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          id: 'album-ep',
          name: 'Great EP',
          album_type: 'single',
          total_tracks: 5,
          release_date: '2024-05-10',
          release_date_precision: 'day',
          artists: [
            {
              id: 'artist-1',
              name: 'Artist Name',
              external_urls: {
                spotify: 'https://open.spotify.com/artist/artist-1',
              },
            },
          ],
          images: [
            { url: 'https://full.example/image.jpg', height: 640, width: 640 },
          ],
          uri: 'spotify:album:album-ep',
          external_urls: { spotify: 'https://open.spotify.com/album/album-ep' },
          tracks: { items: [], total: 5, next: null },
          label: 'Test Label',
          popularity: 40,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockUpsertRelease).toHaveBeenCalledWith(
        expect.objectContaining({
          releaseType: 'ep',
          totalTracks: 5,
        })
      );
    });

    it('prefers full album artwork when available', async () => {
      mockGetSpotifyArtistAlbums.mockResolvedValueOnce({
        albums: [
          {
            id: 'album-artwork',
            name: 'Artwork Release',
            album_type: 'album',
            total_tracks: 10,
            release_date: '2024-01-01',
            release_date_precision: 'day',
            artists: [{ id: 'artist-1', name: 'Artist Name' }],
            images: [
              {
                url: 'https://summary.example/image.jpg',
                height: 300,
                width: 300,
              },
            ],
            uri: 'spotify:album:album-artwork',
            external_urls: {
              spotify: 'https://open.spotify.com/album/album-artwork',
            },
          },
        ],
        total: 1,
        complete: true,
      });

      const fullImage = {
        url: 'https://full.example/image.jpg',
        height: 640,
        width: 640,
      };
      mockGetSpotifyAlbums.mockResolvedValueOnce([
        {
          id: 'album-artwork',
          name: 'Artwork Release',
          album_type: 'album',
          total_tracks: 10,
          release_date: '2024-01-01',
          release_date_precision: 'day',
          artists: [
            {
              id: 'artist-1',
              name: 'Artist Name',
              external_urls: {
                spotify: 'https://open.spotify.com/artist/artist-1',
              },
            },
          ],
          images: [fullImage],
          uri: 'spotify:album:album-artwork',
          external_urls: {
            spotify: 'https://open.spotify.com/album/album-artwork',
          },
          tracks: { items: [], total: 10, next: null },
          label: 'Test Label',
          popularity: 55,
          copyrights: [],
          external_ids: { upc: '123456789012' },
        },
      ]);

      const { importReleasesFromSpotify } = await import(
        '@/lib/discography/spotify-import'
      );

      await importReleasesFromSpotify('profile-123', '6Ghvu1VvMGScGpOUJBAHNH');

      expect(mockGetBestSpotifyImage).toHaveBeenCalledWith([fullImage]);
    });
  });
});
