/**
 * Cross-platform link discovery: ISRC lookups on Apple Music (MusicKit, then
 * iTunes), Deezer, Spotify, Musicfetch and MusicBrainz recording links, with
 * search URL fallbacks for the rest.
 */

import { invalidateSmartLinkContentCache } from '@/lib/cache/releases';
import type { AppleMusicTrack } from '@/lib/dsp-enrichment/types';
import { mapConcurrent } from '@/lib/utils/map-concurrent';
import { parseArtistCreditsFromArtistLine } from './artist-parser';
import { processProviderRecordingArtistCredits } from './artist-queries';
import { loadAppleTracks, lookupAppleMusic } from './discovery-apple';
import {
  discoverMusicBrainzRecordingLinks,
  saveDiscoveredLink,
} from './discovery-links';
import {
  type DiscoveryTrack,
  getDiscoveryTracksForRelease,
  saveDiscoveryTrackLyrics,
} from './discovery-tracks';
import {
  isMusicfetchAvailable,
  lookupByIsrc as musicfetchLookupByIsrc,
} from './musicfetch';
import {
  buildSearchUrl,
  lookupDeezerByIsrc,
  lookupSpotifyByIsrc,
} from './provider-links';
import {
  getReleaseById,
  type ReleaseWithProviders,
  setRecordingPreviewResolutionByIsrc,
  updateRecordingPreviewByIsrc,
  upsertProviderLink,
} from './queries';
import type { ProviderKey } from './types';

export interface DiscoveryResult {
  releaseId: string;
  discovered: {
    provider: string;
    url: string;
    quality: 'canonical' | 'search_fallback';
  }[];
  previewsBackfilled: number;
  errors: string[];
  /** Recording evidence is distinct from release/edition destination proof. */
  recordings: RecordingDiscoveryEvidence[];
  /** Candidates that must not be published as release destinations. */
  recordingCandidates: DiscoveryResult['discovered'];
  releaseEditionUnverified: boolean;
}

export interface RecordingDiscoveryEvidence {
  trackIds: string[];
  isrc: string | null;
  status:
    | 'resolved'
    | 'review_required'
    | 'unresolved'
    | 'unknown'
    | 'unsearched';
  destinations: DiscoveryResult['discovered'];
}

export interface DiscoverLinksOptions {
  /** Bound work per run; omitted recordings remain explicitly unsearched. */
  maxRecordings?: number;
  skipMusicfetch?: boolean;
  /** Skip providers that already have links */
  skipExisting?: boolean;
  /** Apple Music storefront code (default: 'us') */
  storefront?: string;
}

type FallbackPreviewSource =
  | 'musicfetch'
  | 'spotify'
  | 'apple_music'
  | 'deezer';

/**
 * All DSPs that should receive search URL fallbacks when canonical links
 * cannot be resolved. Spotify is excluded because it's always set during
 * the initial import. bandcamp and beatport are excluded because search
 * URLs are not meaningful for those platforms.
 */
const SEARCH_FALLBACK_PROVIDERS: ProviderKey[] = [
  'apple_music',
  'youtube',
  'soundcloud',
  'deezer',
  'amazon_music',
  'tidal',
  'pandora',
  'napster',
  'audiomack',
  'qobuz',
  'anghami',
  'boomplay',
  'iheartradio',
  'tiktok',
];

/**
 * Extract the primary artist name from release metadata.
 * Spotify import stores artist info at metadata.spotifyArtists[0].name.
 */
function extractArtistNameFromMetadata(
  metadata: Record<string, unknown> | undefined | null
): string | null {
  if (!metadata) return null;
  const artists = metadata.spotifyArtists;
  if (!Array.isArray(artists) || artists.length === 0) return null;
  const first = artists[0];
  if (typeof first === 'object' && first !== null && 'name' in first) {
    return typeof first.name === 'string' ? first.name : null;
  }
  return null;
}

type ReleaseInput = {
  release?: ReleaseWithProviders;
  releaseId: string;
  existingProviders: string[];
};

function groupRecordings(
  tracks: DiscoveryTrack[],
  existingProviders: string[],
  options: DiscoverLinksOptions
) {
  const limit =
    Number.isSafeInteger(options.maxRecordings) &&
    (options.maxRecordings ?? 0) > 0
      ? Math.min(options.maxRecordings!, 100)
      : 25;
  const grouped = new Map<string | number, DiscoveryTrack[]>();
  for (const [index, track] of tracks.entries()) {
    const id = track.isrc?.trim().toUpperCase();
    // Keep unknown recordings separate and in their original positions.
    const key = id && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(id) ? id : index;
    const group = grouped.get(key) ?? [];
    group.push(track);
    grouped.set(key, group);
  }
  let searched = 0;
  return Array.from(grouped, ([key, group]) => {
    const isrc = typeof key === 'string' ? key : null;
    const search = isrc !== null && searched++ < limit;
    const apple =
      search &&
      (options.skipExisting === false ||
        !existingProviders.includes('apple_music') ||
        Boolean(group[0]?.creatorProfileId));
    return { group, isrc, search, apple };
  });
}

// Load tracks once. Defer writes and individual read failures to each
// caller's existing release loop, preserving its pacing and error boundary.
async function prepareDiscovery(
  releases: ReleaseInput[],
  options: DiscoverLinksOptions
) {
  const plans = await mapConcurrent(
    releases,
    5,
    async ({ releaseId, existingProviders: supplied, release }) => {
      try {
        const tracks = await getDiscoveryTracksForRelease(releaseId);
        const row = release ?? (await getReleaseById(releaseId));
        const existingProviders = [
          ...new Set([
            ...supplied,
            ...(row?.providerLinks ?? [])
              .filter(link => link.sourceType === 'manual' && link.url)
              .map(link => link.providerId),
          ]),
        ];
        if (row && row.totalTracks > 1) {
          const { discoverAlbums } = await import('./discover-albums');
          return {
            groups: [],
            run: () =>
              discoverAlbums(
                row,
                tracks,
                existingProviders,
                options.storefront ?? 'us',
                groupRecordings(tracks, existingProviders, options)
                  .filter(
                    item => item.search && item.isrc && item.group.length === 1
                  )
                  .flatMap(item => item.group)
              ),
          };
        }
        const groups = groupRecordings(tracks, existingProviders, options);
        return {
          groups,
          run: (matches: Map<string, AppleMusicTrack>) =>
            discoverRecordings(
              releaseId,
              existingProviders,
              options,
              tracks.length,
              groups,
              matches
            ),
        };
      } catch (error) {
        return {
          groups: [],
          run: async () => {
            throw error;
          },
        };
      }
    }
  );
  const ids = new Set<string>();
  for (const { groups } of plans) {
    for (const { apple, isrc } of groups) {
      if (apple && isrc) ids.add(isrc);
    }
  }
  const matches = await loadAppleTracks(ids, options.storefront ?? 'us');
  return plans.map(plan => () => plan.run(matches));
}

export function prepareCatalogDiscovery(
  releases: ReleaseWithProviders[],
  storefront: string
) {
  return prepareDiscovery(
    releases.map(release => ({
      release,
      releaseId: release.id,
      // Search fallback links are still eligible for a canonical upgrade.
      existingProviders: release.providerLinks
        .filter(
          link =>
            (link.metadata as Record<string, unknown> | null)
              ?.discoveredFrom !== 'search_fallback'
        )
        .map(link => link.providerId),
    })),
    { skipExisting: true, storefront, skipMusicfetch: true }
  );
}

export async function discoverLinksForRelease(
  releaseId: string,
  existingProviders: string[] = [],
  options: DiscoverLinksOptions = {}
): Promise<DiscoveryResult> {
  const tasks = await prepareDiscovery(
    [{ releaseId, existingProviders }],
    options
  );
  return tasks[0]();
}

/** Inspect distinct recordings without inferring an edition from its first song. */
async function discoverRecordings(
  releaseId: string,
  existingProviders: string[],
  options: DiscoverLinksOptions,
  trackCount: number,
  groups: ReturnType<typeof groupRecordings>,
  matches: Map<string, AppleMusicTrack>
): Promise<DiscoveryResult> {
  const result: DiscoveryResult = {
    releaseId,
    discovered: [],
    previewsBackfilled: 0,
    errors: [],
    recordings: [],
    recordingCandidates: [],
    releaseEditionUnverified: trackCount > 1,
  };
  if (trackCount === 0) {
    result.errors.push('No tracks found for release');
    return result;
  }
  if (!groups.some(g => g.isrc))
    result.errors.push('No ISRC found on any track');
  for (const { group, isrc, search, apple } of groups) {
    const trackIds = group.map(track => track.id);
    if (!isrc || !search) {
      result.recordings.push({
        trackIds,
        isrc,
        status: isrc ? 'unsearched' : 'unknown',
        destinations: [],
      });
      if (isrc)
        result.errors.push(`Recording discovery limit reached: ${isrc}`);
      continue;
    }
    const trackResult = await discoverLinksForTrack(
      releaseId,
      { ...group[0]!, isrc },
      existingProviders,
      options,
      result.releaseEditionUnverified,
      apple ? matches : undefined
    );
    const destinations = [
      ...trackResult.discovered,
      ...trackResult.recordingCandidates,
    ].filter(link => link.quality === 'canonical');
    result.recordings.push({
      trackIds,
      isrc,
      destinations,
      status:
        destinations.length === 0
          ? 'unresolved'
          : result.releaseEditionUnverified
            ? 'review_required'
            : 'resolved',
    });
    result.discovered.push(...trackResult.discovered);
    result.recordingCandidates.push(...trackResult.recordingCandidates);
    result.previewsBackfilled += trackResult.previewsBackfilled;
    result.errors.push(...trackResult.errors);
  }
  if (result.recordingCandidates.length > 0) {
    result.errors.push(
      'Release edition unverified: recording destinations require release-level confirmation'
    );
  }
  return result;
}

async function discoverLinksForTrack(
  releaseId: string,
  trackWithIsrc: DiscoveryTrack & {
    isrc: string;
  },
  existingProviders: string[],
  options: DiscoverLinksOptions,
  releaseEditionUnverified: boolean,
  appleTracks?: ReadonlyMap<string, AppleMusicTrack>
): Promise<DiscoveryResult> {
  const { skipExisting = true, storefront = 'us' } = options;

  const result: DiscoveryResult = {
    releaseId,
    discovered: [],
    previewsBackfilled: 0,
    errors: [],
    recordings: [],
    recordingCandidates: [],
    releaseEditionUnverified,
  };

  const isrc = trackWithIsrc.isrc;
  const existingSet = new Set(existingProviders);
  let appleMusicPreviewUrl: string | null = null;
  let deezerPreviewUrl: string | null = null;
  let musicfetchPreviewUrl: string | null = null;
  const attemptedPreviewSources: string[] = [];

  // Run lookups in parallel
  const lookupPromises: Promise<void>[] = [];

  // Apple Music lookup — prefer MusicKit API (reliable), fall back to iTunes
  if (appleTracks) {
    attemptedPreviewSources.push('apple_music');
    lookupPromises.push(
      lookupAppleMusic(appleTracks.get(isrc), isrc, storefront)
        .then(async match => {
          if (match) {
            appleMusicPreviewUrl = match.previewUrl;
            if (!existingSet.has('apple_music')) {
              await saveDiscoveredLink({
                releaseId,
                providerId: 'apple_music',
                url: match.url,
                externalId: match.externalId,
                source: match.source,
                isrc,
                result,
              });
            }

            if (match.trackName && match.artistName) {
              try {
                const stored = await processProviderRecordingArtistCredits({
                  creatorProfileId: trackWithIsrc.creatorProfileId,
                  isrc,
                  provider: 'apple_music',
                  sourceEntityId: match.externalId,
                  credits: parseArtistCreditsFromArtistLine(
                    match.trackName,
                    match.artistName
                  ),
                });
                if (stored) {
                  invalidateSmartLinkContentCache(
                    trackWithIsrc.creatorProfileId
                  );
                }
              } catch (error) {
                result.errors.push(
                  `Apple Music credit reconciliation failed: ${error instanceof Error ? error.message : 'Unknown error'}`
                );
              }
            }
          }
        })
        .catch(error => {
          result.errors.push(
            `Apple Music lookup failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        })
    );
  }

  // Deezer lookup — always run when there's a recording to backfill previews for,
  // even if the Deezer link already exists (preview URL may be missing)
  const needsDeezerLookup =
    !skipExisting ||
    !existingSet.has('deezer') ||
    trackWithIsrc.creatorProfileId;
  if (needsDeezerLookup) {
    attemptedPreviewSources.push('deezer');
    lookupPromises.push(
      lookupDeezerByIsrc(isrc)
        .then(async deezerResult => {
          if (deezerResult) {
            // Only save the link if it doesn't already exist
            if (!existingSet.has('deezer')) {
              // Prefer album URL over track URL
              const url = deezerResult.albumUrl ?? deezerResult.url;
              const externalId = deezerResult.albumId ?? deezerResult.trackId;

              await saveDiscoveredLink({
                releaseId,
                providerId: 'deezer',
                url,
                externalId,
                source: 'deezer_isrc',
                isrc,
                result,
                extraMetadata: {
                  trackUrl: deezerResult.url,
                  trackId: deezerResult.trackId,
                },
              });
            }

            // Backfill preview URL from Deezer if recording has none
            if (deezerResult.previewUrl && trackWithIsrc.creatorProfileId) {
              deezerPreviewUrl = deezerResult.previewUrl;
            }
          }
        })
        .catch(error => {
          result.errors.push(
            `Deezer lookup failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        })
    );
  }

  // Musicfetch lookup (supplementary — resolves all other DSPs in one call)
  if (!options.skipMusicfetch && isMusicfetchAvailable()) {
    attemptedPreviewSources.push('musicfetch');
    lookupPromises.push(
      musicfetchLookupByIsrc(isrc, { withLyrics: true })
        .then(async musicfetchResult => {
          if (!musicfetchResult) return;
          const matchedIsrc = musicfetchResult.raw.isrc?.trim().toUpperCase();
          if (!matchedIsrc || matchedIsrc !== isrc) {
            result.errors.push(
              matchedIsrc
                ? `Musicfetch ISRC mismatch: ${isrc}`
                : `Musicfetch ISRC unverified: ${isrc}`
            );
            return;
          }

          // Persist lyrics to the track if returned
          if (musicfetchResult.lyrics) {
            await saveDiscoveryTrackLyrics(
              trackWithIsrc,
              musicfetchResult.lyrics
            );
          }

          for (const [providerKey, url] of Object.entries(
            musicfetchResult.links
          )) {
            // Skip providers already discovered by custom lookups above
            if (existingSet.has(providerKey)) continue;
            // Skip providers already discovered in this run
            if (
              [...result.discovered, ...result.recordingCandidates].some(
                d => d.provider === providerKey
              )
            )
              continue;

            await saveDiscoveredLink({
              releaseId,
              providerId: providerKey,
              url,
              externalId: null,
              source: 'musicfetch_isrc',
              isrc,
              result,
            });
          }

          // Backfill preview URL from MusicFetch if recording has none
          const mfPreview = musicfetchResult.raw.previewUrl;
          if (
            typeof mfPreview === 'string' &&
            mfPreview.startsWith('https://') &&
            trackWithIsrc.creatorProfileId
          ) {
            musicfetchPreviewUrl = mfPreview;
          }
        })
        .catch(error => {
          result.errors.push(
            `Musicfetch lookup failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        })
    );
  }

  await Promise.all(lookupPromises);
  const needsSpotifyLink =
    !existingSet.has('spotify') &&
    !result.discovered.some(link => link.provider === 'spotify');
  const spotifyMatch =
    needsSpotifyLink || !musicfetchPreviewUrl
      ? await lookupSpotifyByIsrc(isrc, { market: storefront.toUpperCase() })
      : null;
  if (spotifyMatch && needsSpotifyLink) {
    await saveDiscoveredLink({
      releaseId,
      providerId: 'spotify',
      url: spotifyMatch.url,
      externalId: spotifyMatch.trackId,
      source: 'spotify_isrc',
      isrc,
      result,
    });
  }
  await discoverMusicBrainzRecordingLinks({
    releaseId,
    isrc,
    existingSet,
    result,
  });

  if (trackWithIsrc.creatorProfileId) {
    if (!musicfetchPreviewUrl) attemptedPreviewSources.push('spotify');
    const spotifyPreviewUrl = musicfetchPreviewUrl
      ? null
      : (spotifyMatch?.previewUrl ?? null);

    const previewCandidates: Array<{
      previewUrl: string;
      source: FallbackPreviewSource;
    }> = [
      musicfetchPreviewUrl
        ? { previewUrl: musicfetchPreviewUrl, source: 'musicfetch' }
        : null,
      spotifyPreviewUrl
        ? { previewUrl: spotifyPreviewUrl, source: 'spotify' }
        : null,
      appleMusicPreviewUrl
        ? { previewUrl: appleMusicPreviewUrl, source: 'apple_music' }
        : null,
      deezerPreviewUrl
        ? { previewUrl: deezerPreviewUrl, source: 'deezer' }
        : null,
    ].filter(
      (value): value is { previewUrl: string; source: FallbackPreviewSource } =>
        Boolean(value)
    );

    for (const candidate of previewCandidates) {
      const updated = await updateRecordingPreviewByIsrc(
        trackWithIsrc.creatorProfileId,
        isrc,
        candidate.previewUrl
      );
      if (updated) {
        await setRecordingPreviewResolutionByIsrc(
          trackWithIsrc.creatorProfileId,
          isrc,
          {
            status: 'fallback',
            source: candidate.source,
            attemptedSources: attemptedPreviewSources,
          }
        );
        result.previewsBackfilled++;
        break;
      }
    }

    if (previewCandidates.length === 0) {
      await setRecordingPreviewResolutionByIsrc(
        trackWithIsrc.creatorProfileId,
        isrc,
        {
          status: 'unknown',
          source: null,
          attemptedSources: attemptedPreviewSources,
        }
      );
    }
  }

  // Generate search URL fallbacks for any DSPs not resolved above.
  // This ensures every release gets at least a search link for all supported
  // platforms, even when MusicFetch is unavailable or returns partial results.
  const discoveredProviders = new Set([
    ...existingProviders,
    ...result.discovered.map(d => d.provider),
  ]);

  const undiscovered = SEARCH_FALLBACK_PROVIDERS.filter(
    p => !discoveredProviders.has(p) && (!skipExisting || !existingSet.has(p))
  );

  if (!releaseEditionUnverified && undiscovered.length > 0) {
    const release = await getReleaseById(releaseId);
    const artistName =
      extractArtistNameFromMetadata(release?.metadata ?? null) ?? '';
    const trackTitle = trackWithIsrc.title;

    for (const provider of undiscovered) {
      const searchUrl = buildSearchUrl(
        provider,
        { title: trackTitle, artistName, isrc },
        { storefront }
      );
      if (!searchUrl) {
        result.errors.push(
          `Search fallback unavailable for provider: ${provider}`
        );
        continue;
      }

      await upsertProviderLink({
        releaseId,
        providerId: provider,
        url: searchUrl,
        externalId: null,
        sourceType: 'ingested',
        metadata: {
          discoveredFrom: 'search_fallback',
          discoveredAt: new Date().toISOString(),
          isrc,
        },
      });

      result.discovered.push({
        provider,
        url: searchUrl,
        quality: 'search_fallback',
      });
    }
  }

  return result;
}

/**
 * Discover links for multiple releases
 * Processes sequentially to respect API rate limits
 */
export async function discoverLinksForReleases(
  releases: Array<{
    releaseId: string;
    existingProviders: string[];
  }>,
  options: DiscoverLinksOptions = {}
): Promise<DiscoveryResult[]> {
  const results: DiscoveryResult[] = [];

  const tasks = await prepareDiscovery(releases, options);
  for (const [index, run] of tasks.entries()) {
    const result = await run();
    results.push(result);

    // Small delay between releases to be nice to APIs
    if (index < releases.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }

  return results;
}
