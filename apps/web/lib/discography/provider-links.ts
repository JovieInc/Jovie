import * as Sentry from '@sentry/nextjs';

import {
  buildSearchUrl as registryBuildSearchUrl,
  STREAMING_DSP_KEYS,
} from '@/lib/dsp-registry';
import { captureError } from '@/lib/error-tracking';
import {
  isMusicResolverFamilyEnabled,
  musicfetchNetworkAllowed,
} from '@/lib/music-resolver/musicfetch-gate';
import { buildSpotifyTrackUrl } from '@/lib/spotify';
import { spotifyClient } from '@/lib/spotify/client';

import {
  isMusicfetchAvailable,
  lookupByIsrc as musicfetchLookupByIsrc,
} from './musicfetch';
import type { ProviderKey } from './types';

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

export interface AppleMusicLookupResult {
  url: string;
  trackId: string | null;
  previewUrl: string | null;
  trackName: string | null;
  artistName: string | null;
}

export interface SpotifyLookupResult {
  url: string;
  trackId: string;
  previewUrl: string | null;
}

export interface DeezerLookupResult {
  url: string;
  trackId: string;
  albumUrl: string | null;
  albumId: string | null;
  /** 30-second audio preview URL, or null if unavailable */
  previewUrl: string | null;
  /** Deezer's own track title and lead artist, when the payload has them */
  title?: string;
  artistName?: string;
  /** False when Deezer says the track is not playable in the caller's country */
  readable?: boolean;
}

/**
 * Look up a track on Deezer by ISRC
 * Uses the undocumented but reliable /track/isrc:{ISRC} endpoint
 */
export async function lookupDeezerByIsrc(
  isrc: string,
  options: { fetcher?: typeof fetch } = {}
): Promise<DeezerLookupResult | null> {
  const fetcher = options.fetcher ?? fetch;

  try {
    const response = await fetcher(
      `https://api.deezer.com/track/isrc:${encodeURIComponent(isrc)}`
    );

    if (!response.ok) return null;

    const payload = (await response.json()) as {
      error?: { type: string; message: string };
      id?: number;
      link?: string;
      preview?: string;
      title?: unknown;
      readable?: unknown;
      artist?: { name?: unknown };
      album?: {
        id?: number;
        link?: string;
      };
    };

    // Deezer returns error object instead of 404
    if (payload.error || !payload.id || !payload.link) return null;

    // Normalize empty/non-string preview to null, validate HTTPS
    const rawPreview =
      typeof payload.preview === 'string' ? payload.preview.trim() : '';
    const previewUrl = rawPreview?.startsWith('https://') ? rawPreview : null;

    return {
      url: payload.link,
      trackId: String(payload.id),
      albumUrl: payload.album?.link ?? null,
      albumId: payload.album?.id ? String(payload.album.id) : null,
      previewUrl,
      ...(typeof payload.title === 'string' && payload.title.trim()
        ? { title: payload.title.trim() }
        : {}),
      ...(typeof payload.artist?.name === 'string' && payload.artist.name.trim()
        ? { artistName: payload.artist.name.trim() }
        : {}),
      ...(typeof payload.readable === 'boolean'
        ? { readable: payload.readable }
        : {}),
    };
  } catch (error) {
    Sentry.addBreadcrumb({
      category: 'discography',
      message: 'Deezer lookup failed',
      level: 'debug',
      data: {
        isrc,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    return null;
  }
}

export async function lookupAppleMusicByIsrc(
  isrc: string,
  options: { storefront?: string; fetcher?: typeof fetch } = {}
): Promise<AppleMusicLookupResult | null> {
  const storefront = options.storefront ?? DEFAULT_APPLE_STOREFRONT;
  const fetcher = options.fetcher ?? fetch;

  try {
    const response = await fetcher(
      `https://itunes.apple.com/lookup?isrc=${encodeURIComponent(isrc)}&country=${storefront}&entity=song`
    );

    if (!response.ok) return null;

    const payload = (await response.json()) as {
      resultCount?: number;
      results?: Array<Record<string, unknown>>;
    };

    if (!payload.results || payload.results.length === 0) return null;

    const match = payload.results.find(
      result => typeof result.trackViewUrl === 'string'
    );

    if (!match || typeof match.trackViewUrl !== 'string') return null;

    const rawTrackId = match.trackId;
    let trackId: string | null;
    if (typeof rawTrackId === 'number') {
      trackId = String(rawTrackId);
    } else if (typeof rawTrackId === 'string') {
      trackId = rawTrackId;
    } else {
      trackId = null;
    }

    const canonicalUrl = match.trackViewUrl.replace(
      'itunes.apple.com',
      'music.apple.com'
    );
    const previewUrl =
      typeof match.previewUrl === 'string' &&
      match.previewUrl.startsWith('https://')
        ? match.previewUrl
        : null;

    return {
      url: canonicalUrl,
      trackId,
      previewUrl,
      trackName: typeof match.trackName === 'string' ? match.trackName : null,
      artistName:
        typeof match.artistName === 'string' ? match.artistName : null,
    };
  } catch (error) {
    Sentry.addBreadcrumb({
      category: 'discography',
      message: 'Apple Music lookup failed',
      level: 'debug',
      data: {
        isrc,
        storefront,
        error: error instanceof Error ? error.message : String(error),
      },
    });
    return null;
  }
}

export async function lookupSpotifyByIsrc(
  isrc: string,
  options: { market?: string } = {}
): Promise<SpotifyLookupResult | null> {
  const market = options.market ?? 'US';

  try {
    const payload = await spotifyClient.requestJson<{
      tracks?: {
        items?: Array<{
          id: string;
          preview_url: string | null;
          external_urls?: { spotify?: string };
        }>;
      };
    }>(
      `/search?q=${encodeURIComponent('isrc:' + isrc)}&type=track&limit=1&market=${encodeURIComponent(market)}`
    );

    const match = payload.tracks?.items?.[0];
    if (!match?.id) return null;

    const previewUrl =
      typeof match.preview_url === 'string' &&
      match.preview_url.startsWith('https://')
        ? match.preview_url
        : null;

    return {
      url: match.external_urls?.spotify ?? buildSpotifyTrackUrl(match.id),
      trackId: match.id,
      previewUrl,
    };
  } catch (error) {
    captureError('Spotify ISRC lookup failed', error, {
      route: 'discography',
      isrc,
      market,
    });
    return null;
  }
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
  options: { storefront: string; fetcher: typeof fetch }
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
      lookupSpotifyByIsrc(track.isrc).then(result => {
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
