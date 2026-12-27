/**
 * DSP Artist Discovery Job Processor
 *
 * Discovers matching artist profiles on other DSPs (like Apple Music)
 * for a creator profile. Uses ISRC-based matching with confidence scoring.
 *
 * Triggered after a user connects their Spotify profile to automatically
 * discover matching profiles on other platforms.
 */

import 'server-only';

import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { z } from 'zod';

import { type DbOrTransaction, db } from '@/lib/db';
import { dspArtistMatches } from '@/lib/db/schema/dsp-enrichment';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  type EnrichedDestination,
  persistUnclaimedDestinations,
} from '@/lib/discography/unclaimed-artist-enrichment';
import { resolveEntityIds } from '@/lib/entity/resolve';
import { captureError } from '@/lib/error-tracking';
import {
  enqueueDspArtistDiscoveryJob,
  enqueueDspTrackEnrichmentJob,
} from '@/lib/ingestion/jobs';
import { logger } from '@/lib/utils/logger';

import { setEnrichmentJobStatus } from '../enrichment-status';
import {
  convertAppleMusicToIsrcMatches,
  convertDeezerToIsrcMatches,
  type LocalArtistData,
  type LocalTrackData,
  orchestrateMatching,
  selectTracksForMatching,
  validateMatch,
} from '../matching';
import {
  bulkLookupByIsrc,
  getArtist,
  isAppleMusicAvailable,
  MAX_ISRC_BATCH_SIZE,
} from '../providers/apple-music';
import {
  bulkLookupDeezerByIsrc,
  getDeezerArtist,
  isDeezerAvailable,
} from '../providers/deezer';
import { isMusicBrainzAvailable } from '../providers/musicbrainz';
import type {
  DspArtistDiscoveryResult,
  DspMatchStatus,
  DspProviderId,
  ScoredArtistMatch,
} from '../types';
import { fetchLocalArtist, fetchLocalTracks } from './local-catalog';
import {
  discoverArtistLinks,
  matchingReleaseBarcodes,
} from './musicbrainz-artist-links';
import {
  loadMusicBrainzCandidates,
  MusicBrainzUnavailable,
} from './musicbrainz-candidates';

// ============================================================================
// Payload Schema
// ============================================================================

export const dspArtistDiscoveryPayloadSchema = z.object({
  creatorProfileId: z.string().uuid(),
  spotifyArtistId: z.string(),
  targetProviders: z
    .array(z.enum(['apple_music', 'deezer', 'musicbrainz']))
    .default(['apple_music']),
  dedupKey: z.string(),
});

export type DspArtistDiscoveryPayloadSchema = z.infer<
  typeof dspArtistDiscoveryPayloadSchema
>;

// ============================================================================
// Constants
// ============================================================================

/** Minimum tracks needed to attempt discovery */
const MIN_TRACKS_FOR_DISCOVERY = 3;

/** Maximum tracks to sample for ISRC matching */
const MAX_TRACKS_FOR_MATCHING = 20;

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Store a match result in the database.
 */
async function storeMatch(
  tx: DbOrTransaction,
  creatorProfileId: string,
  providerId: DspProviderId,
  match: ScoredArtistMatch,
  status: DspMatchStatus,
  suggestions: EnrichedDestination[] = []
): Promise<string | null> {
  const now = new Date();
  const confidenceBreakdown = {
    ...match.confidenceBreakdown,
    meta: {
      calculatedAt: now.toISOString(),
      version: 1,
      matchingIsrcs: match.matchingIsrcs.slice(0, 10),
      ...(suggestions.length ? { linkSuggestions: suggestions } : {}),
    },
  };

  const [result] = await tx
    .insert(dspArtistMatches)
    .values({
      creatorProfileId,
      providerId,
      externalArtistId: match.externalArtistId,
      externalArtistName: match.externalArtistName,
      externalArtistUrl: match.externalArtistUrl ?? null,
      externalArtistImageUrl: match.externalArtistImageUrl ?? null,
      confidenceScore: String(match.confidenceScore),
      confidenceBreakdown,
      matchingIsrcCount: match.matchingIsrcs.length,
      matchingUpcCount: match.matchingUpcs.length,
      totalTracksChecked: match.totalTracksChecked,
      status,
      confirmedAt: status === 'auto_confirmed' ? now : null,
      matchSource: 'isrc_discovery',
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [dspArtistMatches.creatorProfileId, dspArtistMatches.providerId],
      set: {
        externalArtistId: match.externalArtistId,
        externalArtistName: match.externalArtistName,
        externalArtistUrl: match.externalArtistUrl ?? null,
        externalArtistImageUrl: match.externalArtistImageUrl ?? null,
        confidenceScore: String(match.confidenceScore),
        confidenceBreakdown,
        matchingIsrcCount: match.matchingIsrcs.length,
        matchingUpcCount: match.matchingUpcs.length,
        totalTracksChecked: match.totalTracksChecked,
        status,
        confirmedAt: status === 'auto_confirmed' ? now : null,
        matchSource: 'isrc_discovery',
        updatedAt: now,
      },
      // Recheck the persisted decision atomically: confirm/reject preserves
      // matchSource, and may happen while provider requests are in flight.
      where: and(
        eq(dspArtistMatches.status, 'suggested'),
        or(
          isNull(dspArtistMatches.matchSource),
          ne(dspArtistMatches.matchSource, 'manual')
        )
      ),
    })
    .returning({ id: dspArtistMatches.id });

  return result?.id ?? null;
}

// ============================================================================
// Provider-Specific Discovery
// ============================================================================

/**
 * Discover Apple Music artist match.
 */
async function discoverAppleMusicMatch(
  tx: DbOrTransaction,
  localTracks: LocalTrackData[],
  localArtist: LocalArtistData,
  creatorProfileId: string
): Promise<{
  match: ScoredArtistMatch | null;
  status: DspMatchStatus | null;
  error?: string;
}> {
  if (!isAppleMusicAvailable()) {
    return { match: null, status: null, error: 'Apple Music not available' };
  }

  // Select tracks for matching
  const selectedTracks = selectTracksForMatching(
    localTracks,
    MAX_TRACKS_FOR_MATCHING
  );

  if (selectedTracks.length < MIN_TRACKS_FOR_DISCOVERY) {
    return {
      match: null,
      status: null,
      error: `Not enough tracks with ISRCs (need ${MIN_TRACKS_FOR_DISCOVERY}, have ${selectedTracks.length})`,
    };
  }

  // Batch lookup ISRCs
  const isrcs = selectedTracks
    .map(t => t.isrc)
    .filter((isrc): isrc is string => isrc !== null);

  // Process in batches of 25 (Apple Music limit)
  const allTracks = new Map<
    string,
    Awaited<ReturnType<typeof bulkLookupByIsrc>> extends Map<string, infer T>
      ? T
      : never
  >();

  for (let i = 0; i < isrcs.length; i += MAX_ISRC_BATCH_SIZE) {
    const batch = isrcs.slice(i, i + MAX_ISRC_BATCH_SIZE);
    const batchResults = await bulkLookupByIsrc(batch);
    for (const [isrc, track] of batchResults) {
      allTracks.set(isrc, track);
    }
  }

  // Convert to ISRC match results
  const rawIsrcMatches = convertAppleMusicToIsrcMatches(
    allTracks,
    selectedTracks
  );

  // Filter out Various Artists and compilation matches to prevent false positives
  const isrcMatches = rawIsrcMatches.filter(m => {
    const name = m.matchedTrack.artistName.toLowerCase();
    return (
      !name.includes('various artists') &&
      !name.includes('various artist') &&
      !name.includes('compilation')
    );
  });

  if (isrcMatches.length === 0) {
    return {
      match: null,
      status: null,
      error: 'No valid ISRC matches found (filtered compilations)',
    };
  }

  // Fetch artist profiles for enrichment - parallelized to avoid N+1 queries
  const artistIdList = Array.from(
    new Set(isrcMatches.map(m => m.matchedTrack.artistId))
  ).filter(id => id !== 'unknown');

  const artistProfiles = new Map<
    string,
    { url?: string; imageUrl?: string; name?: string }
  >();

  // Fetch artist profiles in parallel with concurrency limit
  const ARTIST_FETCH_CONCURRENCY = 5;
  for (let i = 0; i < artistIdList.length; i += ARTIST_FETCH_CONCURRENCY) {
    const batch = artistIdList.slice(i, i + ARTIST_FETCH_CONCURRENCY);
    const results = await Promise.allSettled(batch.map(id => getArtist(id)));

    results.forEach((result, idx) => {
      if (result.status === 'fulfilled' && result.value) {
        const artist = result.value;
        artistProfiles.set(batch[idx], {
          url: artist.attributes?.url,
          imageUrl: artist.attributes?.artwork?.url
            ?.replace('{w}', '300')
            .replace('{h}', '300'),
          name: artist.attributes?.name,
        });
      }
      // Rejected promises are silently ignored (continue without profile data)
    });
  }

  // Orchestrate matching with minimum 3 ISRC matches for safer auto-confirmation
  const matchingResult = orchestrateMatching(
    'apple_music',
    isrcMatches,
    localArtist,
    {
      minIsrcMatches: 3,
      artistProfiles,
    }
  );

  if (!matchingResult.bestMatch) {
    return {
      match: null,
      status: null,
      error: matchingResult.errors.join('; ') || 'No match found',
    };
  }

  // Validate the match
  const validation = validateMatch(matchingResult.bestMatch, localArtist);
  if (!validation.valid) {
    return {
      match: null,
      status: null,
      error: validation.reason ?? 'Match validation failed',
    };
  }

  // Determine status (auto-confirm if threshold met)
  const status: DspMatchStatus = matchingResult.bestMatch.shouldAutoConfirm
    ? 'auto_confirmed'
    : 'suggested';

  // Store the match
  const matchId = await storeMatch(
    tx,
    creatorProfileId,
    'apple_music',
    matchingResult.bestMatch,
    status
  );

  if (!matchId) return { match: null, status: null };

  // If auto-confirmed and upsert succeeded (not blocked by an existing decision),
  // update the creator profile and enqueue release enrichment
  if (status === 'auto_confirmed') {
    await tx
      .update(creatorProfiles)
      .set({ appleMusicId: matchingResult.bestMatch.externalArtistId })
      .where(eq(creatorProfiles.id, creatorProfileId));

    // Fire-and-forget: enqueue release enrichment to link Apple Music URLs
    void enqueueDspTrackEnrichmentJob({
      creatorProfileId,
      matchId,
      providerId: 'apple_music',
      externalArtistId: matchingResult.bestMatch.externalArtistId,
    }).catch(error => {
      logger.warn('Failed to enqueue release enrichment after auto-confirm', {
        creatorProfileId,
        matchId,
        error,
      });
    });
  }

  return { match: matchingResult.bestMatch, status };
}

/**
 * Discover Deezer artist match.
 */
async function discoverDeezerMatch(
  tx: DbOrTransaction,
  localTracks: LocalTrackData[],
  localArtist: LocalArtistData,
  creatorProfileId: string
): Promise<{
  match: ScoredArtistMatch | null;
  status: DspMatchStatus | null;
  error?: string;
}> {
  if (!isDeezerAvailable())
    return { match: null, status: null, error: 'Deezer not available' };
  const selectedTracks = selectTracksForMatching(
    localTracks,
    MAX_TRACKS_FOR_MATCHING
  );
  if (selectedTracks.length < MIN_TRACKS_FOR_DISCOVERY) {
    return {
      match: null,
      status: null,
      error: `Not enough tracks with ISRCs (need ${MIN_TRACKS_FOR_DISCOVERY}, have ${selectedTracks.length})`,
    };
  }
  const isrcs = selectedTracks
    .map(t => t.isrc)
    .filter((isrc): isrc is string => isrc !== null);
  const allTracks = await bulkLookupDeezerByIsrc(isrcs);
  const rawIsrcMatches = convertDeezerToIsrcMatches(allTracks, selectedTracks);
  const isrcMatches = rawIsrcMatches.filter(m => {
    const name = m.matchedTrack.artistName.toLowerCase();
    return (
      !name.includes('various artists') &&
      !name.includes('various artist') &&
      !name.includes('compilation')
    );
  });
  if (isrcMatches.length === 0)
    return {
      match: null,
      status: null,
      error: 'No valid ISRC matches found on Deezer',
    };
  const artistIdList = Array.from(
    new Set(isrcMatches.map(m => m.matchedTrack.artistId))
  );
  const artistProfiles = new Map<
    string,
    { url?: string; imageUrl?: string; name?: string }
  >();
  const ARTIST_FETCH_CONCURRENCY = 5;
  for (let i = 0; i < artistIdList.length; i += ARTIST_FETCH_CONCURRENCY) {
    const batch = artistIdList.slice(i, i + ARTIST_FETCH_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(id => getDeezerArtist(id))
    );
    results.forEach((result, idx) => {
      if (result.status === 'fulfilled' && result.value) {
        const artist = result.value;
        artistProfiles.set(batch[idx], {
          url: artist.link,
          imageUrl: artist.picture_big || artist.picture_medium || undefined,
          name: artist.name,
        });
      }
    });
  }
  const matchingResult = orchestrateMatching(
    'deezer',
    isrcMatches,
    localArtist,
    { minIsrcMatches: 3, artistProfiles }
  );
  if (!matchingResult.bestMatch)
    return {
      match: null,
      status: null,
      error: matchingResult.errors.join('; ') || 'No Deezer match found',
    };
  const validation = validateMatch(matchingResult.bestMatch, localArtist);
  if (!validation.valid)
    return {
      match: null,
      status: null,
      error: validation.reason ?? 'Match validation failed',
    };
  const status: DspMatchStatus = matchingResult.bestMatch.shouldAutoConfirm
    ? 'auto_confirmed'
    : 'suggested';
  const matchId = await storeMatch(
    tx,
    creatorProfileId,
    'deezer',
    matchingResult.bestMatch,
    status
  );
  if (!matchId) return { match: null, status: null };
  if (status === 'auto_confirmed') {
    await tx
      .update(creatorProfiles)
      .set({ deezerId: matchingResult.bestMatch.externalArtistId })
      .where(eq(creatorProfiles.id, creatorProfileId));
    void enqueueDspTrackEnrichmentJob({
      creatorProfileId,
      matchId,
      providerId: 'deezer',
      externalArtistId: matchingResult.bestMatch.externalArtistId,
    }).catch(error => {
      logger.warn(
        'Failed to enqueue release enrichment after Deezer auto-confirm',
        { creatorProfileId, matchId, error }
      );
    });
  }
  return { match: matchingResult.bestMatch, status };
}

/**
 * Discover MusicBrainz artist match.
 */
async function discoverMusicBrainzMatch(
  tx: DbOrTransaction,
  localTracks: LocalTrackData[],
  localArtist: LocalArtistData,
  creatorProfileId: string
): Promise<{
  match: ScoredArtistMatch | null;
  status: DspMatchStatus | null;
  error?: string;
}> {
  if (!isMusicBrainzAvailable()) {
    throw new MusicBrainzUnavailable('MusicBrainz not available');
  }
  const selectedTracks = selectTracksForMatching(
    localTracks,
    MAX_TRACKS_FOR_MATCHING
  );
  if (selectedTracks.length < MIN_TRACKS_FOR_DISCOVERY) {
    return {
      match: null,
      status: null,
      error: `Not enough tracks with ISRCs (need ${MIN_TRACKS_FOR_DISCOVERY}, have ${selectedTracks.length})`,
    };
  }
  const { recordings, isrcMatches, artists, artistProfiles } =
    await loadMusicBrainzCandidates(selectedTracks);
  if (isrcMatches.length === 0)
    return {
      match: null,
      status: null,
      error: 'No valid ISRC matches found on MusicBrainz',
    };
  const upcMatches = await matchingReleaseBarcodes(
    tx,
    creatorProfileId,
    selectedTracks,
    recordings,
    artists,
    localArtist.spotifyId ?? ''
  );
  const matchingResult = orchestrateMatching(
    'musicbrainz',
    isrcMatches,
    localArtist,
    { minIsrcMatches: 3, artistProfiles, upcMatches }
  );
  if (!matchingResult.bestMatch)
    return {
      match: null,
      status: null,
      error: matchingResult.errors.join('; ') || 'No MusicBrainz match found',
    };
  const validation = validateMatch(matchingResult.bestMatch, localArtist);
  if (!validation.valid)
    return {
      match: null,
      status: null,
      error: validation.reason ?? 'Match validation failed',
    };
  const status: DspMatchStatus = matchingResult.bestMatch.shouldAutoConfirm
    ? 'auto_confirmed'
    : 'suggested';
  const artist = artists.get(matchingResult.bestMatch.externalArtistId);
  const links =
    status === 'auto_confirmed' && artist && localArtist.spotifyId
      ? await discoverArtistLinks(
          tx,
          creatorProfileId,
          artist,
          localArtist.spotifyId
        )
      : [];
  const matchId = await storeMatch(
    tx,
    creatorProfileId,
    'musicbrainz',
    matchingResult.bestMatch,
    status,
    links.filter(link => !link.verified)
  );
  logger.debug('Stored MusicBrainz match', {
    matchId,
    creatorProfileId,
    status,
  });
  if (!matchId) return { match: null, status: null };
  if (status === 'auto_confirmed') {
    const mbid = matchingResult.bestMatch.externalArtistId;
    await tx
      .update(creatorProfiles)
      .set({ musicbrainzId: mbid })
      .where(eq(creatorProfiles.id, creatorProfileId));

    await persistUnclaimedDestinations(
      tx,
      creatorProfileId,
      { destinations: links.filter(link => link.verified) },
      'artist_discovery'
    );

    const sourceRequestUrl = localArtist.spotifyId
      ? `https://open.spotify.com/artist/${localArtist.spotifyId}`
      : `https://musicbrainz.org/artist/${mbid}`;
    try {
      await resolveEntityIds(
        tx,
        creatorProfileId,
        mbid,
        sourceRequestUrl,
        artist ?? null
      );
    } catch (err) {
      logger.warn('Entity resolution after MusicBrainz auto-confirm failed', {
        creatorProfileId,
        mbid,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { match: matchingResult.bestMatch, status };
}

// ============================================================================
// Job Processor
// ============================================================================

/**
 * Dispatch discovery to the appropriate provider.
 * Returns null for unsupported providers.
 */
function discoverForProvider(
  tx: DbOrTransaction,
  providerId: DspProviderId,
  localTracks: LocalTrackData[],
  localArtist: LocalArtistData,
  creatorProfileId: string
): Promise<{
  match: ScoredArtistMatch | null;
  status: DspMatchStatus | null;
  error?: string;
}> | null {
  switch (providerId) {
    case 'apple_music':
      return discoverAppleMusicMatch(
        tx,
        localTracks,
        localArtist,
        creatorProfileId
      );
    case 'deezer':
      return discoverDeezerMatch(
        tx,
        localTracks,
        localArtist,
        creatorProfileId
      );
    case 'musicbrainz':
      return discoverMusicBrainzMatch(
        tx,
        localTracks,
        localArtist,
        creatorProfileId
      );
    default:
      return null;
  }
}

async function processProviderDiscovery(
  tx: DbOrTransaction,
  providerId: DspProviderId,
  localTracks: Awaited<ReturnType<typeof fetchLocalTracks>>,
  localArtist: NonNullable<Awaited<ReturnType<typeof fetchLocalArtist>>>,
  creatorProfileId: string,
  result: DspArtistDiscoveryResult
): Promise<void> {
  try {
    const discoveryPromise = discoverForProvider(
      tx,
      providerId,
      localTracks,
      localArtist,
      creatorProfileId
    );
    if (!discoveryPromise) {
      result.errors.push(`${providerId}: Unsupported provider`);
      return;
    }
    const { match, status, error } = await discoveryPromise;
    if (match && status) {
      result.matches.push({
        providerId,
        status,
        externalArtistId: match.externalArtistId,
        externalArtistName: match.externalArtistName,
        confidenceScore: match.confidenceScore,
      });
    } else if (error) {
      result.errors.push(`${providerId}: ${error}`);
    }
  } catch (error) {
    if (error instanceof MusicBrainzUnavailable) throw error;
    const message =
      error instanceof Error ? error.message : 'Unknown error occurred';
    result.errors.push(`${providerId}: ${message}`);
  }
}

/**
 * Process a DSP artist discovery job.
 */
export async function processDspArtistDiscoveryJob(
  tx: DbOrTransaction,
  jobPayload: unknown,
  standalone = false
): Promise<DspArtistDiscoveryResult> {
  const payload = dspArtistDiscoveryPayloadSchema.parse(jobPayload);
  const { creatorProfileId, spotifyArtistId, targetProviders } = payload;

  const result: DspArtistDiscoveryResult = {
    creatorProfileId,
    matches: [],
    errors: [],
  };

  const [localTracks, localArtist] = await Promise.all([
    fetchLocalTracks(tx, creatorProfileId),
    fetchLocalArtist(tx, creatorProfileId, spotifyArtistId),
  ]);

  if (!localArtist) {
    result.errors.push('Creator profile not found');
    await setEnrichmentJobStatus(tx, creatorProfileId, 'isrc', 'failed');
    return result;
  }
  if (localTracks.length < MIN_TRACKS_FOR_DISCOVERY) {
    result.errors.push(
      `Not enough tracks with ISRCs (need ${MIN_TRACKS_FOR_DISCOVERY}, have ${localTracks.length})`
    );
    // Not enough tracks is not a failure — it's expected for new artists
    await setEnrichmentJobStatus(tx, creatorProfileId, 'isrc', 'complete');
    return result;
  }

  for (const providerId of targetProviders) {
    try {
      await processProviderDiscovery(
        tx,
        providerId,
        localTracks,
        localArtist,
        creatorProfileId,
        result
      );
    } catch (error) {
      if (!standalone || !(error instanceof MusicBrainzUnavailable))
        throw error;
      await enqueueDspArtistDiscoveryJob({
        creatorProfileId,
        spotifyArtistId,
        targetProviders: ['musicbrainz'],
      });
      result.errors.push(`musicbrainz: ${error.message}`);
    }
  }

  // If no matches were found but errors occurred, capture to Sentry so
  // failed discovery jobs are visible in production monitoring.
  if (result.matches.length === 0 && result.errors.length > 0) {
    void captureError(
      '[DSP Discovery] All providers failed for artist discovery',
      new Error(result.errors.join('; ')),
      {
        creatorProfileId,
        spotifyArtistId,
        targetProviders,
        errors: result.errors,
      }
    );
    await setEnrichmentJobStatus(tx, creatorProfileId, 'isrc', 'failed');
  } else {
    await setEnrichmentJobStatus(tx, creatorProfileId, 'isrc', 'complete');
  }

  return result;
}

/**
 * Process discovery job with standalone database operations.
 */
export async function processDspArtistDiscoveryJobStandalone(
  jobPayload: unknown
): Promise<DspArtistDiscoveryResult> {
  return processDspArtistDiscoveryJob(db, jobPayload, true);
}
