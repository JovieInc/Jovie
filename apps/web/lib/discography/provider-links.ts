import {
  buildSearchUrl as registryBuildSearchUrl,
  STREAMING_DSP_KEYS,
} from '@/lib/dsp-registry';
import { captureError } from '@/lib/error-tracking';
import {
  isMusicResolverFamilyEnabled,
  musicfetchNetworkAllowed,
} from '@/lib/music-resolver/musicfetch-gate';
import type { ProviderHealth } from '@/lib/music-resolver/provider-outcome';
import { spotifyClient } from '@/lib/spotify/client';

import {
  isMusicfetchAvailable,
  lookupByIsrc as musicfetchLookupByIsrc,
} from './musicfetch';
import {
  lookupAppleMusicByIsrc,
  lookupDeezerByIsrc,
  lookupSpotifyByIsrc,
} from './provider-isrc-lookups';
import type { ProviderKey } from './types';

export {
  type AppleMusicLookupResult,
  type DeezerLookupResult,
  lookupAppleMusicByIsrc,
  lookupAppleMusicByIsrcOutcome,
  lookupDeezerByIsrc,
  lookupDeezerByIsrcOutcome,
  lookupSpotifyByIsrc,
  lookupSpotifyByIsrcOutcome,
  type ProviderLookupOptions,
  type SpotifyLookupResult,
} from './provider-isrc-lookups';

export type ProviderLinkQuality =
  | 'canonical'
  | 'search_fallback'
  | 'manual_override';

export interface ProviderLink {
  provider: ProviderKey;
  url: string;
  quality: ProviderLinkQuality;
  discovered_from: string;
  provider_id?: string;
}

export interface ResolvedProviderLinks {
  links: ProviderLink[];
  /** Track lyrics from MusicFetch, if available */
  lyrics?: string;
}

export interface TrackDescriptor {
  title: string;
  artistName: string;
  isrc?: string | null;
}

export interface ResolveProviderLinksOptions {
  storefront?: string;
  providers?: ProviderKey[];
  overrides?: Partial<
    Record<
      ProviderKey,
      {
        url: string;
        discovered_from?: string;
      }
    >
  >;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  health?: ProviderHealth;
}

const DEFAULT_PROVIDERS: ProviderKey[] = STREAMING_DSP_KEYS as ProviderKey[];

const DEFAULT_APPLE_STOREFRONT = 'us';

function buildSearchQuery(track: TrackDescriptor): string {
  const parts = [track.isrc, track.artistName, track.title]
    .filter((value): value is string => Boolean(value?.trim()))
    .map(value => value.trim());

  return encodeURIComponent(parts.join(' '));
}

export function buildSearchUrl(
  provider: ProviderKey,
  track: TrackDescriptor,
  options: { storefront?: string } = {}
): string | null {
  const query = buildSearchQuery(track);
  return registryBuildSearchUrl(provider, decodeURIComponent(query), {
    storefront: options.storefront ?? DEFAULT_APPLE_STOREFRONT,
  });
}

function processManualOverrides(
  overrides: ResolveProviderLinksOptions['overrides'],
  links: ProviderLink[],
  seenProviders: Set<ProviderKey>
): void {
  if (!overrides) return;

  for (const [provider, override] of Object.entries(overrides)) {
    if (!override) continue;
    const key = provider as ProviderKey;
    seenProviders.add(key);
    links.push({
      provider: key,
      url: override.url,
      quality: 'manual_override',
      discovered_from: override.discovered_from ?? 'manual_override',
    });
  }
}

async function runIsrcLookups(
  track: TrackDescriptor,
  providers: ProviderKey[],
  seenProviders: Set<ProviderKey>,
  links: ProviderLink[],
  options: {
    storefront: string;
    fetcher: typeof fetch;
    signal?: AbortSignal;
    health?: ProviderHealth;
  }
): Promise<string | undefined> {
  if (!track.isrc) return undefined;

  let discoveredLyrics: string | undefined;

  const lookupPromises: Promise<void>[] = [];

  // Apple Music ISRC lookup
  if (providers.includes('apple_music') && !seenProviders.has('apple_music')) {
    lookupPromises.push(
      lookupAppleMusicByIsrc(track.isrc, options).then(result => {
        if (result) {
          links.push({
            provider: 'apple_music',
            url: result.url,
            quality: 'canonical',
            discovered_from: 'apple_music_isrc',
            provider_id: result.trackId ?? undefined,
          });
          seenProviders.add('apple_music');
        }
      })
    );
  }

  // Deezer ISRC lookup
  if (providers.includes('deezer') && !seenProviders.has('deezer')) {
    lookupPromises.push(
      lookupDeezerByIsrc(track.isrc, options).then(result => {
        if (result) {
          // Prefer album URL over track URL for releases
          links.push({
            provider: 'deezer',
            url: result.albumUrl ?? result.url,
            quality: 'canonical',
            discovered_from: 'deezer_isrc',
            provider_id: result.albumId ?? result.trackId,
          });
          seenProviders.add('deezer');
        }
      })
    );
  }

  const inHouse = isMusicResolverFamilyEnabled('provider_links');
  if (
    inHouse &&
    spotifyClient.isAvailable() &&
    providers.includes('spotify') &&
    !seenProviders.has('spotify')
  ) {
    lookupPromises.push(
      lookupSpotifyByIsrc(track.isrc, {
        signal: options.signal,
      }).then(result => {
        if (!result) return;
        links.push({
          provider: 'spotify',
          url: result.url,
          quality: 'canonical',
          discovered_from: 'spotify_isrc',
          provider_id: result.trackId,
        });
        seenProviders.add('spotify');
      })
    );
  }

  // MusicFetch fills DSPs we do not call directly. It stays off when the
  // token is missing or a 401 has already marked the vendor dormant, and
  // it runs only after the in-house ladder when that cutover is on.
  const musicfetchAllowed =
    isMusicfetchAvailable() && musicfetchNetworkAllowed();
  if (musicfetchAllowed && !inHouse) {
    lookupPromises.push(
      musicfetchLookupByIsrc(track.isrc, { withLyrics: true }).then(result => {
        if (!result) return;

        if (result.lyrics) {
          discoveredLyrics = result.lyrics;
        }

        for (const [providerKey, url] of Object.entries(result.links)) {
          const key = providerKey as ProviderKey;
          // Only use musicfetch results for providers that are requested
          // AND not already resolved by a custom lookup or manual override
          if (providers.includes(key) && !seenProviders.has(key)) {
            links.push({
              provider: key,
              url,
              quality: 'canonical',
              discovered_from: 'musicfetch_isrc',
            });
            seenProviders.add(key);
          }
        }
      })
    );
  }

  const results = await Promise.allSettled(lookupPromises);

  for (const result of results) {
    if (result.status === 'rejected') {
      captureError('DSP ISRC lookup failed', result.reason, {
        route: 'discography',
        isrc: track.isrc,
      });
    }
  }

  if (
    inHouse &&
    musicfetchAllowed &&
    providers.some(provider => !seenProviders.has(provider))
  ) {
    try {
      const result = await musicfetchLookupByIsrc(track.isrc, {
        withLyrics: true,
      });
      if (result?.lyrics) discoveredLyrics = result.lyrics;
      for (const [providerKey, url] of Object.entries(result?.links ?? {})) {
        const key = providerKey as ProviderKey;
        if (providers.includes(key) && !seenProviders.has(key)) {
          links.push({
            provider: key,
            url,
            quality: 'canonical',
            discovered_from: 'musicfetch_isrc',
          });
          seenProviders.add(key);
        }
      }
    } catch (error) {
      captureError('DSP ISRC lookup failed', error, {
        route: 'discography',
        isrc: track.isrc,
      });
    }
  }

  return discoveredLyrics;
}

export async function resolveProviderLinks(
  track: TrackDescriptor,
  options: ResolveProviderLinksOptions = {}
): Promise<ResolvedProviderLinks> {
  const providers = options.providers ?? DEFAULT_PROVIDERS;
  const storefront = options.storefront ?? DEFAULT_APPLE_STOREFRONT;
  const fetcher = options.fetcher ?? fetch;

  const links: ProviderLink[] = [];
  const seenProviders = new Set<ProviderKey>();

  // Manual overrides take precedence
  processManualOverrides(options.overrides, links, seenProviders);

  // Run ISRC lookups in parallel for speed
  const lyrics = await runIsrcLookups(track, providers, seenProviders, links, {
    storefront,
    fetcher,
    signal: options.signal,
    health: options.health,
  });

  for (const provider of providers) {
    if (seenProviders.has(provider)) continue;

    const searchUrl = buildSearchUrl(provider, track, { storefront });
    // Skip providers without a search URL template (e.g. FLO, JOOX, LINE MUSIC)
    if (!searchUrl) continue;

    links.push({
      provider,
      url: searchUrl,
      quality: 'search_fallback',
      discovered_from: 'search_url',
    });
    seenProviders.add(provider);
  }

  return { links, lyrics };
}
