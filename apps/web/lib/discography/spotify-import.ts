import * as Sentry from '@sentry/nextjs';
import { and, sql as drizzleSql, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  discogTracks,
} from '@/lib/db/schema/content';
import { settleSpotifyImportSuccess } from '@/lib/discography/spotify-import-skip';
import { captureError, captureWarning } from '@/lib/error-tracking';
import { ensureImportedReleasePublishedByDefault } from '@/lib/library/approval-status.server';
import { scheduleAfter } from '@/lib/next/schedule-after';
import {
  buildSpotifyAlbumUrl,
  buildSpotifyTrackUrl,
  getBestSpotifyImage,
  getSpotifyAlbums,
  getSpotifyArtistAlbums,
  getSpotifyTracks,
  parseSpotifyReleaseDate,
  type SpotifyAlbum,
  type SpotifyAlbumFull,
  type SpotifyTrackFull,
} from '@/lib/spotify';
import {
  sanitizeImageUrl,
  sanitizeName,
  sanitizeText,
} from '@/lib/spotify/sanitize';
import { mapConcurrent } from '@/lib/utils/map-concurrent';
import { spotifyArtistIdSchema } from '@/lib/validation/schemas/spotify';
import {
  bindWorkIdentities,
  reserveWorkIdentities,
  resolveIngestOwnership,
  type WorkIdentity,
} from '@/lib/works/shared-works.server';
import {
  parseArtistCredits,
  parseMainArtists,
  type SpotifyArtistInput,
} from './artist-parser';
import {
  processRecordingArtistCredits,
  processReleaseArtistCredits,
} from './artist-queries';
import { reconcileCreditedArtistProfiles } from './collaborator-profile-reconciliation';
import { prepareCatalogDiscovery } from './discovery';
import {
  getReleasesForProfile,
  type ReleaseWithProviders,
  syncProfileGenresFromReleases,
  upsertProviderLink,
  upsertRecording,
  upsertRelease,
  upsertReleaseTrack,
} from './queries';
import { classifySpotifyReleaseType } from './release-type';
import { type GenerateUniqueSlugOptions, generateUniqueSlug } from './slug';
import { findExistingSpotifyRelease } from './spotify-release-identity.server';
import { archiveSpotifyStubDuplicates } from './spotify-stub-duplicates';

// ============================================================================
// Constants
// ============================================================================

/** Maximum number of releases to import in a single operation */
const MAX_RELEASES_PER_IMPORT = 200;

/** Maximum number of tracks per release */
const MAX_TRACKS_PER_RELEASE = 100;

const ISRC_REGEX = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

function sanitizeBoundedInteger(
  value: number | null | undefined,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(min, Math.min(Math.trunc(value), max));
}

function sanitizeBoundedNullableInteger(
  value: number | null | undefined,
  min: number,
  max: number
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }

  return Math.max(min, Math.min(Math.trunc(value), max));
}

function cappedImportLimit(value: number | undefined, limit: number) {
  return sanitizeBoundedInteger(value, 1, limit, limit);
}

function normalizeReleaseIdentity(value: string): string {
  return value
    .normalize('NFKD')
    .replaceAll(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function getSpotifyAlbumIdentity(album: SpotifyAlbum): string {
  const artists = album.artists
    .map(artist => artist.id || normalizeReleaseIdentity(artist.name))
    .sort((left, right) => left.localeCompare(right))
    .join(':');

  return `${normalizeReleaseIdentity(album.name)}:${artists}:${album.release_date}`;
}

function getAlbumMetadataScore(
  album: SpotifyAlbum,
  fullAlbum: SpotifyAlbumFull | undefined
): number {
  const images = fullAlbum?.images?.length ?? album.images.length;
  const tracks = fullAlbum?.tracks?.items ?? [];

  return (
    (fullAlbum?.external_ids?.upc ? 8 : 0) +
    (images > 0 ? 4 : 0) +
    tracks.filter(track => track.preview_url).length * 2 +
    tracks.filter(track => track.external_ids?.isrc).length
  );
}

function dedupeSpotifyAlbums(
  albums: readonly SpotifyAlbum[],
  fullAlbumMap: ReadonlyMap<string, SpotifyAlbumFull>
): SpotifyAlbum[] {
  const canonicalByIdentity = new Map<string, SpotifyAlbum>();

  for (const album of albums) {
    const identity = getSpotifyAlbumIdentity(album);
    const existing = canonicalByIdentity.get(identity);
    if (
      !existing ||
      getAlbumMetadataScore(album, fullAlbumMap.get(album.id)) >
        getAlbumMetadataScore(existing, fullAlbumMap.get(existing.id))
    ) {
      canonicalByIdentity.set(identity, album);
    }
  }

  return [...canonicalByIdentity.values()];
}

export interface SpotifyImportResult {
  success: boolean;
  imported: number;
  updated: number;
  failed: number;
  total: number;
  sharedAlbums: number;
  inFlightAlbums: number;
  releases: ReleaseWithProviders[];
  errors: string[];
}

export interface SpotifyImportOptions {
  /** Unverified selections may consume the catalog but never reserve Work identities. */
  readonly privateCatalog?: (
    albums: readonly import('@/lib/onboarding/catalog-preview.server').PrivateAlbum[]
  ) => Promise<void>;
  /** Restrict discovery polls to releases on or after this date. */
  releaseDateFrom?: Date;
  signal?: AbortSignal;
  /** Include album types. Defaults to ['album', 'single', 'compilation'] */
  includeGroups?: ('album' | 'single' | 'compilation' | 'appears_on')[];
  /** Import tracks for each release. Defaults to true to enable ISRC discovery */
  includeTracks?: boolean;
  /** Override the maximum number of releases imported in this run */
  maxReleases?: number;
  /** Override the maximum number of tracks imported per release */
  maxTracksPerRelease?: number;
  /** Market for availability. Defaults to 'US' */
  market?: string;
  /** Discover cross-platform links after import. Defaults to 'background' */
  discoverLinks?: boolean | 'sync' | 'background';
}

/**
 * Discover cross-platform links for imported releases
 */
async function discoverLinksForReleases(
  creatorProfileId: string,
  market: string
): Promise<void> {
  const importedReleases = await getReleasesForProfile(creatorProfileId, {
    includeDrafts: true,
  });

  const tasks = await prepareCatalogDiscovery(
    importedReleases,
    market.toLowerCase()
  );
  await mapConcurrent(importedReleases, 5, async (release, index) => {
    try {
      await tasks[index]();
    } catch (error) {
      // Don't fail the whole import if discovery fails
      Sentry.addBreadcrumb({
        category: 'spotify-import',
        message: `Discovery failed for ${release.title}`,
        level: 'debug',
        data: { releaseId: release.id, error },
      });
    }
  });
}

function scheduleBackgroundDiscovery(task: () => Promise<void>): void {
  scheduleAfter(task);
}

async function reconcileCollaboratorProfilesBestEffort(
  creatorProfileId: string,
  ownerSpotifyId: string
): Promise<void> {
  try {
    await reconcileCreditedArtistProfiles(creatorProfileId, ownerSpotifyId);
  } catch (error) {
    // Catalog import remains available if profile reconciliation encounters a
    // provider or identity conflict. The reconciliation is idempotent and will
    // retry on the next import/backfill without guessing from artist names.
    await captureWarning(
      'Credited artist profile reconciliation could not complete',
      error,
      { source: 'spotify_import', creatorProfileId }
    );
  }
}

/**
 * Import a batch of albums and track results
 */
async function importAlbumBatch(
  creatorProfileId: string,
  albumsToImport: SpotifyAlbum[],
  fullAlbumMap: Map<string, SpotifyAlbumFull>,
  maxTracksPerRelease: number,
  result: SpotifyImportResult,
  ownerSpotifyId: string,
  signal?: AbortSignal
): Promise<void> {
  for (const album of albumsToImport) {
    signal?.throwIfAborted();
    try {
      const fullAlbum = fullAlbumMap.get(album.id);
      const outcome = await importSingleRelease(
        creatorProfileId,
        album,
        fullAlbum,
        maxTracksPerRelease,
        ownerSpotifyId
      );
      if (outcome === 'imported') result.imported++;
      else if (outcome === 'shared') result.sharedAlbums++;
      else if (outcome === 'in_flight') result.inFlightAlbums++;
    } catch (error) {
      result.failed++;
      const message = error instanceof Error ? error.message : 'Unknown error';
      const sanitizedAlbumName = sanitizeName(album.name);
      result.errors.push(
        `Failed to import "${sanitizedAlbumName}": ${message}`
      );

      captureError(`Failed to import album ${album.id}`, error, {
        source: 'spotify_import',
        albumId: album.id,
        albumName: sanitizedAlbumName,
        creatorProfileId,
      });
    }
  }
}

function mergeFullTrackMetadata(
  album: SpotifyAlbumFull,
  fullTracksById: Map<string, SpotifyTrackFull>
): SpotifyAlbumFull {
  return {
    ...album,
    tracks: {
      ...album.tracks,
      items: album.tracks.items.map(track => {
        const fullTrack = fullTracksById.get(track.id);
        if (!fullTrack) return track;

        return {
          ...track,
          external_ids: fullTrack.external_ids,
          preview_url: track.preview_url ?? fullTrack.preview_url,
        };
      }),
    },
  };
}

function normalizeSpotifyIsrc(isrc: string | undefined): string | null {
  if (!isrc) return null;

  const normalized = isrc.replaceAll(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!ISRC_REGEX.test(normalized)) return null;

  return normalized;
}

function logTrackIsrcCoverage(album: SpotifyAlbumFull): void {
  const tracks = album.tracks.items;
  if (tracks.length === 0) return;

  const tracksWithIsrc = tracks.filter(
    track => normalizeSpotifyIsrc(track.external_ids?.isrc) !== null
  ).length;

  if (tracksWithIsrc !== tracks.length) {
    captureWarning('Spotify ISRC coverage is incomplete for album tracks', {
      source: 'spotify_import',
      albumId: album.id,
      albumName: sanitizeName(album.name),
      totalTracks: tracks.length,
      tracksWithIsrc,
      tracksMissingIsrc: tracks.length - tracksWithIsrc,
      coverageRatio: Number((tracksWithIsrc / tracks.length).toFixed(3)),
    });
  }
}

/**
 * Import all releases from a Spotify artist profile into the database
 *
 * Security:
 * - Validates Spotify artist ID format
 * - Sanitizes all imported data
 * - Limits number of releases per import
 * - Tracks errors with Sentry
 */
export async function importReleasesFromSpotify(
  creatorProfileId: string,
  spotifyArtistId: string,
  options: SpotifyImportOptions = {}
): Promise<SpotifyImportResult> {
  const {
    includeGroups = ['album', 'single', 'compilation'],
    includeTracks = true, // Default to true for ISRC discovery
    discoverLinks: discoverLinksOpt,
    maxReleases,
    releaseDateFrom,
    signal,
    maxTracksPerRelease,
    market = 'US',
  } = options;

  // Normalize legacy boolean values to the new string union.
  // `true` preserves original sync behavior; only omitted defaults to background.
  const discoverLinksMode =
    discoverLinksOpt === true ? 'sync' : (discoverLinksOpt ?? 'background');

  const result: SpotifyImportResult = {
    success: false,
    imported: 0,
    updated: 0,
    failed: 0,
    total: 0,
    sharedAlbums: 0,
    inFlightAlbums: 0,
    releases: [],
    errors: [],
  };

  // Validate Spotify artist ID before making any API calls
  const idValidation = spotifyArtistIdSchema.safeParse(spotifyArtistId);
  if (!idValidation.success) {
    result.errors.push('Invalid Spotify artist ID format');
    Sentry.captureMessage('Invalid Spotify artist ID in import', {
      level: 'warning',
      extra: { spotifyArtistId, creatorProfileId },
    });
    return result;
  }

  // Validate creator profile ID
  if (!creatorProfileId || typeof creatorProfileId !== 'string') {
    result.errors.push('Invalid creator profile ID');
    return result;
  }

  return Sentry.startSpan(
    { op: 'spotify.import', name: 'Import releases from Spotify' },
    async span => {
      span.setAttribute('spotify.artist_id', spotifyArtistId);
      span.setAttribute('creator_profile_id', creatorProfileId);

      try {
        const maxReleasesPerImport = cappedImportLimit(
          maxReleases,
          MAX_RELEASES_PER_IMPORT
        );

        // 1. Fetch all albums from Spotify
        const artistCatalog = await getSpotifyArtistAlbums(spotifyArtistId, {
          includeGroups,
          market,
          ...(signal ? { signal } : {}),
        });
        const { albums: spotifyAlbums, total: spotifyTotal } = artistCatalog;
        result.total = Math.min(spotifyTotal, maxReleasesPerImport);

        if (!artistCatalog.complete || spotifyAlbums.length !== spotifyTotal) {
          result.errors.push(
            `Spotify artist catalog is incomplete (${spotifyAlbums.length} of ${spotifyTotal} albums observed): ${artistCatalog.issue ?? 'pagination did not account for every album'}. No releases were imported.`
          );
          return result;
        }

        if (spotifyAlbums.length === 0 && options.privateCatalog) {
          await options.privateCatalog([]);
          result.success = true;
          return result;
        }
        const matchingAlbums = releaseDateFrom
          ? spotifyAlbums.filter(
              album =>
                parseSpotifyReleaseDate(
                  album.release_date,
                  album.release_date_precision
                ) >= releaseDateFrom
            )
          : spotifyAlbums;

        if (releaseDateFrom && matchingAlbums.length === 0) {
          return { ...result, success: true, total: 0 };
        }

        if (spotifyAlbums.length === 0) {
          await reconcileCollaboratorProfilesBestEffort(
            creatorProfileId,
            spotifyArtistId
          );
          result.success = true;
          result.releases = await getReleasesForProfile(creatorProfileId, {
            includeDrafts: true,
          });
          return result;
        }

        // Safety limit: cap number of releases
        const albumsToImport = matchingAlbums.slice(0, maxReleasesPerImport);
        if (matchingAlbums.length > maxReleasesPerImport) {
          captureWarning('Spotify import truncated due to limit', {
            totalReleases: matchingAlbums.length,
            limit: maxReleasesPerImport,
            spotifyArtistId,
          });
        }

        span.setAttribute('spotify.album_count', albumsToImport.length);

        // Private imports commit under a fresh proof check, including settings.
        if (!options.privateCatalog && !releaseDateFrom) {
          try {
            const { creatorProfiles } = await import('@/lib/db/schema');
            const [current] = await db
              .select({ settings: creatorProfiles.settings })
              .from(creatorProfiles)
              .where(eq(creatorProfiles.id, creatorProfileId))
              .limit(1);
            const currentSettings = (current?.settings ?? {}) as Record<
              string,
              unknown
            >;
            await db
              .update(creatorProfiles)
              .set({
                settings: {
                  ...currentSettings,
                  spotifyImportTotal: result.total,
                },
              })
              .where(eq(creatorProfiles.id, creatorProfileId));
          } catch {
            // Non-critical: progress bar falls back to shimmer if this fails
          }
        }
        // 2. Get full album details (includes tracks and UPC)
        const albumIds = albumsToImport.map(a => a.id);
        const fullAlbums = includeTracks
          ? await getSpotifyAlbums(
              albumIds,
              market,
              ...(signal ? [signal] : [])
            )
          : [];

        const effectiveMaxTracksPerRelease = cappedImportLimit(
          maxTracksPerRelease,
          MAX_TRACKS_PER_RELEASE
        );
        const spotifyTrackIds = fullAlbums.flatMap(album =>
          album.tracks.items
            .slice(0, effectiveMaxTracksPerRelease)
            .map(track => track.id)
        );
        const fullTracks = includeTracks
          ? await getSpotifyTracks(
              spotifyTrackIds,
              market,
              ...(signal ? [signal] : [])
            )
          : [];
        const fullTracksById = new Map<string, SpotifyTrackFull>(
          fullTracks.map(track => [track.id, track])
        );

        // Create a map for quick lookup
        const fullAlbumMap = new Map<string, SpotifyAlbumFull>();
        for (const album of fullAlbums) {
          const enrichedAlbum = mergeFullTrackMetadata(album, fullTracksById);
          logTrackIsrcCoverage({
            ...enrichedAlbum,
            tracks: {
              ...enrichedAlbum.tracks,
              items: enrichedAlbum.tracks.items.slice(
                0,
                effectiveMaxTracksPerRelease
              ),
            },
          });
          fullAlbumMap.set(album.id, enrichedAlbum);
        }

        // Spotify can return market-specific editions with different album IDs
        // for the same creator/title. Collapse those editions before writes and
        // prefer the edition with the richest artwork/audio identifiers.
        const canonicalAlbums = dedupeSpotifyAlbums(
          albumsToImport,
          fullAlbumMap
        );
        result.total = canonicalAlbums.length;

        if (options.privateCatalog) {
          const copies = canonicalAlbums.map(album => {
            const full = fullAlbumMap.get(album.id);
            if (includeTracks && !full)
              throw new Error('Incomplete album details');
            const { sanitizedTitle, artworkUrl } = sanitizeAlbumMetadata(
              album,
              full
            );
            return {
              id: album.id,
              title: sanitizedTitle,
              artworkUrl,
              releaseDate: album.release_date,
              releaseType: album.album_type,
              spotifyUrl: buildSpotifyAlbumUrl(album.id),
              tracks: full?.tracks.items.slice(0, effectiveMaxTracksPerRelease),
            };
          });
          await options.privateCatalog(copies);
          result.imported = copies.length;
          result.success = true;
          return result;
        }
        signal?.throwIfAborted();

        // 3. Import each canonical album
        await importAlbumBatch(
          creatorProfileId,
          canonicalAlbums,
          fullAlbumMap,
          effectiveMaxTracksPerRelease,
          result,
          spotifyArtistId,
          signal
        );

        if (releaseDateFrom) {
          result.success = result.failed === 0;
          return result;
        }

        // Credits are now authoritative and current. Reconcile collaborator
        // profiles from those structured rows rather than parsing release copy.
        await reconcileCollaboratorProfilesBestEffort(
          creatorProfileId,
          spotifyArtistId
        );

        // 4. Sync profile genres from release data (best-effort)
        try {
          await syncProfileGenresFromReleases(creatorProfileId);
        } catch (error) {
          // Non-critical: don't fail the import if genre sync fails
          Sentry.addBreadcrumb({
            category: 'spotify-import',
            message: 'Genre sync failed',
            level: 'warning',
            data: { creatorProfileId, error },
          });
        }

        // 5. Discover cross-platform links
        if (discoverLinksMode && includeTracks) {
          if (discoverLinksMode === 'sync') {
            await discoverLinksForReleases(creatorProfileId, market);
          } else {
            // Use after() in request scope, but fall back for tests and other
            // non-request call sites that still need fire-and-forget behavior.
            scheduleBackgroundDiscovery(() =>
              discoverLinksForReleases(creatorProfileId, market).catch(
                error => {
                  captureWarning('Background link discovery failed', error, {
                    source: 'spotify_import',
                    creatorProfileId,
                  });
                }
              )
            );
          }
        }

        // 6. Fetch the final state
        result.releases = await getReleasesForProfile(creatorProfileId, {
          includeDrafts: true,
        });
        result.success = settleSpotifyImportSuccess(result);

        span.setAttribute('spotify.imported_count', result.imported);
        span.setAttribute('spotify.failed_count', result.failed);

        return result;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        result.errors.push(`Import failed: ${message}`);

        captureError('Spotify import failed', error, {
          source: 'spotify_import',
          spotifyArtistId,
          creatorProfileId,
        });

        return result;
      }
    }
  );
}

/**
 * Sanitize album metadata fields
 */
function sanitizeAlbumMetadata(
  album: SpotifyAlbum,
  fullAlbum?: SpotifyAlbumFull
) {
  const sanitizedTitle = sanitizeName(album.name);
  const preferredImages =
    fullAlbum?.images && fullAlbum.images.length > 0
      ? fullAlbum.images
      : album.images;
  const rawArtworkUrl = getBestSpotifyImage(preferredImages);
  const artworkUrl = rawArtworkUrl ? sanitizeImageUrl(rawArtworkUrl) : null;
  const sanitizedLabel = fullAlbum?.label
    ? sanitizeText(fullAlbum.label, 200)
    : null;
  const sanitizedUpc = fullAlbum?.external_ids?.upc
    ? fullAlbum.external_ids.upc.replaceAll(/[^a-zA-Z0-9]/g, '').slice(0, 20)
    : null;

  // Get popularity from full album (more reliable) or basic album
  const rawPopularity = fullAlbum?.popularity ?? album.popularity;
  const popularity =
    typeof rawPopularity === 'number' && Number.isFinite(rawPopularity)
      ? Math.min(100, Math.max(0, Math.round(rawPopularity)))
      : null;

  // Extract genres from full album (Spotify returns genres on album objects)
  const genres =
    fullAlbum?.genres && fullAlbum.genres.length > 0
      ? fullAlbum.genres.slice(0, 10).map(g => sanitizeText(g, 100))
      : null;

  // Extract copyright line (℗ = phonographic copyright, type 'P')
  const pCopyright = fullAlbum?.copyrights?.find(c => c.type === 'P');
  const copyrightLine = pCopyright?.text
    ? sanitizeText(pCopyright.text, 500)
    : null;

  // Extract distributor from © copyright (type 'C')
  const cCopyright = fullAlbum?.copyrights?.find(c => c.type === 'C');
  const distributor = cCopyright?.text
    ? sanitizeText(cCopyright.text, 500)
    : null;

  return {
    sanitizedTitle,
    artworkUrl,
    sanitizedLabel,
    sanitizedUpc,
    popularity,
    genres,
    copyrightLine,
    distributor,
  };
}

/**
 * Parse and sanitize artist credits from album
 */
function parseAlbumArtistInputs(
  album: SpotifyAlbum,
  fullAlbum?: SpotifyAlbumFull
): SpotifyArtistInput[] {
  return album.artists.map(a => ({
    id: a.id,
    name: sanitizeName(a.name),
    images: fullAlbum?.images,
  }));
}

/**
 * Fetch existing track slugs to preserve them across re-imports
 */
async function fetchExistingTrackSlugs(
  creatorProfileId: string,
  releaseId: string,
  spotifyTrackIds: string[]
): Promise<Map<string, { id: string; slug: string }>> {
  const existingTracksBySpotifyId = new Map<
    string,
    { id: string; slug: string }
  >();

  if (spotifyTrackIds.length === 0) {
    return existingTracksBySpotifyId;
  }

  // Check new model (discogRecordings) first
  const recordingRows = await db
    .select({
      id: discogRecordings.id,
      slug: discogRecordings.slug,
      spotifyTrackId:
        drizzleSql<string>`${discogRecordings.metadata} ->> 'spotifyId'`.as(
          'spotify_track_id'
        ),
    })
    .from(discogRecordings)
    .where(
      and(
        eq(discogRecordings.creatorProfileId, creatorProfileId),
        inArray(
          drizzleSql<string>`${discogRecordings.metadata} ->> 'spotifyId'`,
          spotifyTrackIds
        )
      )
    );

  for (const row of recordingRows) {
    if (!row.spotifyTrackId) continue;
    existingTracksBySpotifyId.set(row.spotifyTrackId, {
      id: row.id,
      slug: row.slug,
    });
  }

  // A provider's alternate version may exist only as a release appearance.
  // Its saved URL takes precedence over the shared recording's slug. Include
  // position because the same recording can appear twice on one release.
  const occurrenceRows = await db
    .select({
      id: discogReleaseTracks.recordingId,
      slug: discogReleaseTracks.slug,
      discNumber: discogReleaseTracks.discNumber,
      trackNumber: discogReleaseTracks.trackNumber,
      spotifyTrackId:
        drizzleSql<string>`${discogReleaseTracks.metadata} ->> 'spotifyId'`.as(
          'spotify_track_id'
        ),
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogReleases,
      eq(discogReleaseTracks.releaseId, discogReleases.id)
    )
    .innerJoin(
      discogRecordings,
      eq(discogReleaseTracks.recordingId, discogRecordings.id)
    )
    .where(
      and(
        eq(discogReleases.creatorProfileId, creatorProfileId),
        eq(discogRecordings.creatorProfileId, creatorProfileId),
        eq(discogReleaseTracks.releaseId, releaseId),
        inArray(
          drizzleSql<string>`${discogReleaseTracks.metadata} ->> 'spotifyId'`,
          spotifyTrackIds
        )
      )
    );

  for (const row of occurrenceRows) {
    if (!row.spotifyTrackId) continue;
    existingTracksBySpotifyId.set(
      `${row.spotifyTrackId}:${row.discNumber}:${row.trackNumber}`,
      { id: row.id, slug: row.slug }
    );
  }

  // Fall back to legacy tracks for any not found in recordings
  const missingIds = spotifyTrackIds.filter(
    id => !existingTracksBySpotifyId.has(id)
  );
  if (missingIds.length > 0) {
    const rows = await db
      .select({
        id: discogTracks.id,
        slug: discogTracks.slug,
        spotifyTrackId:
          drizzleSql<string>`${discogTracks.metadata} ->> 'spotifyId'`.as(
            'spotify_track_id'
          ),
      })
      .from(discogTracks)
      .where(
        and(
          eq(discogTracks.creatorProfileId, creatorProfileId),
          inArray(
            drizzleSql<string>`${discogTracks.metadata} ->> 'spotifyId'`,
            missingIds
          )
        )
      );

    for (const row of rows) {
      if (!row.spotifyTrackId) continue;
      existingTracksBySpotifyId.set(row.spotifyTrackId, {
        id: row.id,
        slug: row.slug,
      });
    }
  }

  return existingTracksBySpotifyId;
}

/**
 * Process tracks for a release
 */
async function processTracksForRelease(
  release: { id: string },
  creatorProfileId: string,
  fullAlbum: SpotifyAlbumFull,
  maxTracksPerRelease: number,
  slugContext: GenerateUniqueSlugOptions = {}
): Promise<boolean> {
  const tracksToImport = fullAlbum.tracks.items.slice(0, maxTracksPerRelease);
  const spotifyTrackIds = [
    ...new Set(tracksToImport.map(t => t.id).filter(Boolean)),
  ];
  const existingTracksBySpotifyId = await fetchExistingTrackSlugs(
    creatorProfileId,
    release.id,
    spotifyTrackIds
  );

  let hasExplicit = false;

  for (const track of tracksToImport) {
    if (track.explicit) {
      hasExplicit = true;
    }

    const sanitizedTrackTitle = sanitizeName(track.name);
    const trackNumber = sanitizeBoundedInteger(track.track_number, 1, 999, 1);
    const discNumber = sanitizeBoundedInteger(track.disc_number, 1, 99, 1);
    const savedOccurrence = track.id
      ? existingTracksBySpotifyId.get(
          `${track.id}:${discNumber}:${trackNumber}`
        )
      : undefined;
    const existingTrack =
      savedOccurrence ??
      (track.id ? existingTracksBySpotifyId.get(track.id) : undefined);
    const trackSlug =
      existingTrack?.slug ??
      (await generateUniqueSlug(
        creatorProfileId,
        sanitizedTrackTitle,
        'track',
        existingTrack?.id,
        slugContext
      ));

    const sanitizedIsrc = normalizeSpotifyIsrc(track.external_ids?.isrc);

    const sanitizedPreviewUrl = track.preview_url
      ? sanitizeSpotifyPreviewUrl(track.preview_url)
      : null;
    const audioFallbackUrl = sanitizedPreviewUrl;
    const audioFallbackFormat = audioFallbackUrl ? 'mp3' : null;

    const trackArtistInputs: SpotifyArtistInput[] = track.artists.map(a => ({
      id: a.id,
      name: sanitizeName(a.name),
    }));
    const trackArtistCredits = parseArtistCredits(
      track.name,
      trackArtistInputs
    );

    // An accepted occurrence already identifies its canonical recording. Its
    // public slug is not a recording identity, and absent provider fields must
    // not erase that recording's facts on replay. Enrichment is separate.
    const createdRecording = savedOccurrence
      ? { id: savedOccurrence.id }
      : await upsertRecording({
          creatorProfileId,
          title: sanitizedTrackTitle,
          slug: trackSlug,
          isrc: sanitizedIsrc,
          durationMs: sanitizeBoundedNullableInteger(
            track.duration_ms,
            0,
            60 * 60 * 1000
          ),
          isExplicit: track.explicit,
          previewUrl: sanitizedPreviewUrl,
          audioUrl: audioFallbackUrl,
          audioFormat: audioFallbackFormat,
          sourceType: 'ingested',
          metadata: {
            spotifyId: track.id,
            spotifyUri: track.uri,
            spotifyArtists: trackArtistInputs,
            spotifyCredits: trackArtistCredits,
          },
        });

    // New model: upsert release track (recording appearance on release)
    const createdReleaseTrack = await upsertReleaseTrack({
      releaseId: release.id,
      recordingId: createdRecording.id,
      title: sanitizedTrackTitle,
      slug: trackSlug,
      trackNumber,
      discNumber,
      isExplicit: track.explicit,
      sourceType: 'ingested',
      metadata: {
        spotifyId: track.id,
      },
    });

    // Provider link on release_track (new model)
    await upsertProviderLink({
      releaseTrackId: createdReleaseTrack.id,
      providerId: 'spotify',
      url: buildSpotifyTrackUrl(track.id),
      externalId: null,
      sourceType: 'ingested',
      isPrimary: true,
      metadata: {
        providerExternalId: track.id,
        isrc: sanitizedIsrc,
      },
    });

    await processRecordingArtistCredits(
      createdRecording.id,
      trackArtistCredits,
      {
        deleteExisting: false,
        sourceType: 'ingested',
        provider: 'spotify',
        sourceEntityId: track.id,
      }
    );
  }

  // Update release explicit flag if any track is explicit
  if (hasExplicit) {
    await db
      .update(discogReleases)
      .set({ isExplicit: true, updatedAt: new Date() })
      .where(eq(discogReleases.id, release.id));
  }

  return hasExplicit;
}

/**
 * Import a single release from Spotify data
 *
 * Security:
 * - Sanitizes all text fields (title, label, artist names)
 * - Validates and sanitizes image URLs
 * - Limits track count per release
 */
async function importSingleRelease(
  creatorProfileId: string,
  album: SpotifyAlbum,
  fullAlbum: SpotifyAlbumFull | undefined,
  maxTracksPerRelease: number,
  ownerSpotifyId: string
): Promise<'imported' | 'shared' | 'in_flight'> {
  const metadata = sanitizeAlbumMetadata(album, fullAlbum);
  const normalizedTitle = normalizeReleaseIdentity(metadata.sanitizedTitle);

  const existingRelease = await findExistingSpotifyRelease(creatorProfileId, {
    providerAlbumId: album.id,
    upc: metadata.sanitizedUpc,
    normalizedTitle,
    artistIds: album.artists.map(artist => artist.id),
    releaseDate: parseSpotifyReleaseDate(
      fullAlbum?.release_date ?? album.release_date,
      fullAlbum?.release_date_precision ?? album.release_date_precision
    ),
  });

  const identities: WorkIdentity[] = [
    { kind: 'upc', value: metadata.sanitizedUpc ?? '' },
    { kind: 'spotify_album', value: album.id },
  ];
  if (existingRelease) {
    await reserveWorkIdentities(db, {
      ownerProfileId: creatorProfileId,
      identities,
    });
  } else {
    const ownership = await resolveIngestOwnership(db, {
      profileId: creatorProfileId,
      identities,
    });
    if (ownership.kind !== 'create') return ownership.kind;
  }

  const effectiveAlbumType = fullAlbum?.album_type ?? album.album_type;
  const effectiveTotalTracks = fullAlbum?.total_tracks ?? album.total_tracks;

  const releaseType = classifySpotifyReleaseType(
    effectiveAlbumType,
    effectiveTotalTracks
  );
  const releaseDate = parseSpotifyReleaseDate(
    fullAlbum?.release_date ?? album.release_date,
    fullAlbum?.release_date_precision ?? album.release_date_precision
  );
  const releaseYear = releaseDate?.getUTCFullYear() ?? null;

  // Other main-artist credits on the album are co-primary artists: they
  // qualify a colliding title (`seaside-heights-with-vigel`). Version is never
  // inferred from the title.
  const slugContext: GenerateUniqueSlugOptions = {
    year: releaseYear,
    releaseDate,
    coPrimary: album.artists
      .filter(artist => artist.id !== ownerSpotifyId)
      .map(artist => sanitizeName(artist.name)),
  };
  const slug =
    existingRelease?.slug ??
    (await generateUniqueSlug(
      creatorProfileId,
      metadata.sanitizedTitle,
      'release',
      existingRelease?.id,
      slugContext
    ));
  const releaseArtistInputs = parseAlbumArtistInputs(album, fullAlbum);
  const releaseArtistCredits = parseMainArtists(releaseArtistInputs);

  // Upsert the release with sanitized data
  const release = await upsertRelease({
    creatorProfileId,
    title: metadata.sanitizedTitle,
    slug,
    releaseType,
    releaseDate,
    label: metadata.sanitizedLabel,
    upc: metadata.sanitizedUpc,
    totalTracks: Math.min(effectiveTotalTracks, maxTracksPerRelease),
    isExplicit: false,
    genres: metadata.genres,
    copyrightLine: metadata.copyrightLine,
    distributor: metadata.distributor,
    artworkUrl: metadata.artworkUrl,
    spotifyPopularity: metadata.popularity,
    sourceType: 'ingested',
    metadata: {
      spotifyId: album.id,
      spotifyUri: album.uri,
      spotifyArtists: album.artists.map(a => ({
        id: a.id,
        name: sanitizeName(a.name),
      })),
      spotifyCredits: releaseArtistCredits,
      importedAt: new Date().toISOString(),
    },
  });

  await upsertProviderLink({
    releaseId: release.id,
    providerId: 'spotify',
    url: buildSpotifyAlbumUrl(album.id),
    externalId: null,
    sourceType: 'ingested',
    isPrimary: true,
    metadata: {
      providerExternalId: album.id,
    },
  });

  // Process release-level artist credits
  await processReleaseArtistCredits(release.id, releaseArtistCredits, {
    deleteExisting: false,
    sourceType: 'ingested',
    provider: 'spotify',
    sourceEntityId: album.id,
  });

  // Import tracks if we have full album data
  if (fullAlbum?.tracks?.items) {
    await processTracksForRelease(
      release,
      creatorProfileId,
      fullAlbum,
      maxTracksPerRelease,
      slugContext
    );
  }

  await bindWorkIdentities(db, {
    ownerProfileId: creatorProfileId,
    releaseId: release.id,
    identities,
  });
  await archiveSpotifyStubDuplicates(creatorProfileId, release.id, album.id);
  await ensureImportedReleasePublishedByDefault({
    creatorProfileId,
    releaseId: release.id,
  });
  return 'imported';
}

/**
 * Sanitize a Spotify preview URL
 * Only allows URLs from Spotify CDN domains
 */
function sanitizeSpotifyPreviewUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    // Only allow Spotify CDN domains for preview URLs
    if (
      parsed.hostname.endsWith('.scdn.co') ||
      parsed.hostname.endsWith('.spotifycdn.com')
    ) {
      parsed.protocol = 'https:';
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Get the Spotify artist ID from a creator profile
 * Returns null if not connected
 */
export async function getSpotifyArtistIdForProfile(
  creatorProfileId: string
): Promise<string | null> {
  // This would query the creator_profiles table for the spotify_id field
  // For now, we'll import the db and query directly
  const { db } = await import('@/lib/db');
  const { creatorProfiles } = await import('@/lib/db/schema');
  const { eq } = await import('drizzle-orm');

  const [profile] = await db
    .select({ spotifyId: creatorProfiles.spotifyId })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, creatorProfileId))
    .limit(1);

  return profile?.spotifyId ?? null;
}

/**
 * Sync releases from Spotify for a creator profile
 * This is the main entry point for the sync action
 */
export async function syncReleasesFromSpotify(
  creatorProfileId: string,
  options: SpotifyImportOptions = {}
): Promise<SpotifyImportResult> {
  // Get Spotify artist ID for this profile
  const spotifyArtistId = await getSpotifyArtistIdForProfile(creatorProfileId);

  if (!spotifyArtistId) {
    return {
      success: false,
      imported: 0,
      updated: 0,
      failed: 0,
      total: 0,
      sharedAlbums: 0,
      inFlightAlbums: 0,
      releases: [],
      errors: [
        'No Spotify artist connected. Please connect your Spotify artist profile first.',
      ],
    };
  }

  return importReleasesFromSpotify(creatorProfileId, spotifyArtistId, options);
}
