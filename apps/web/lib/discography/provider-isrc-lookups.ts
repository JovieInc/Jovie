import * as Sentry from '@sentry/nextjs';
import {
  classifyDeezerError,
  type ProviderHealth,
  type ProviderOutcome,
  providerValue,
  retryAfterFromError,
} from '@/lib/music-resolver/provider-outcome';
import {
  readGuardedProviderJson,
  readThroughProviderCache,
} from '@/lib/music-resolver/provider-read';
import { buildSpotifyTrackUrl } from '@/lib/spotify';
import { isSpotifyAvailable, spotifyClient } from '@/lib/spotify/client';

/**
 * ISRC lookups against the catalog providers the resolver fans out to. Every
 * leg is bounded, cancellable, budgeted and classified, so a rate limit or an
 * outage stays distinguishable from "no such track".
 */

const DEFAULT_APPLE_STOREFRONT = 'us';

export interface AppleMusicLookupResult {
  isrc?: string;
  url: string;
  trackId: string | null;
  previewUrl: string | null;
  trackName: string | null;
  artistName: string | null;
}

export interface SpotifyLookupResult {
  isrc?: string;
  trackName?: string;
  artistName?: string;
  url: string;
  trackId: string;
  previewUrl: string | null;
}

export interface DeezerLookupResult {
  isrc?: string;
  url: string;
  trackId: string;
  albumUrl: string | null;
  albumId: string | null;
  /** 30-second audio preview URL, or null if unavailable */
  previewUrl: string | null;
  /** Deezer's own track title and lead artist, when the payload has them */
  title?: string;
  artistName?: string;
  /** Track length in milliseconds, from Deezer's duration in seconds. */
  durationMs?: number;
  /** False when Deezer says the track is not playable in the caller's country */
  readable?: boolean;
}

/** Bounded per-leg budget; the whole public read has 45s and must not be spent here. */
const ISRC_LOOKUP_TIMEOUT_MS = 8_000;

export interface ProviderLookupOptions {
  storefront?: string;
  market?: string;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  health?: ProviderHealth;
}

function noteDegraded(
  provider: string,
  subject: string,
  outcome: ProviderOutcome<unknown>
): void {
  if (outcome.status === 'ok' || outcome.status === 'not_found') return;
  Sentry.addBreadcrumb({
    category: 'discography',
    message: `${provider} lookup failed`,
    level: 'debug',
    data: { subject, status: outcome.status },
  });
}

/** Deezer's undocumented but reliable `/track/isrc:{ISRC}` endpoint. */
export async function lookupDeezerByIsrcOutcome(
  isrc: string,
  options: ProviderLookupOptions = {}
): Promise<ProviderOutcome<DeezerLookupResult>> {
  const outcome = await readGuardedProviderJson({
    provider: 'deezer',
    url: `https://api.deezer.com/track/isrc:${encodeURIComponent(isrc)}`,
    signal: options.signal,
    fetcher: options.fetcher,
    timeoutMs: ISRC_LOOKUP_TIMEOUT_MS,
    health: options.health,
    classify: classifyDeezerError,
    // An injected transport is a test/emulation seam, so replaying across it
    // would leak one harness run's answer into the next.
    cacheKey: options.fetcher ? null : undefined,
  });
  noteDegraded('Deezer', isrc, outcome);
  if (outcome.status !== 'ok') return outcome;

  const payload = outcome.value as {
    isrc?: unknown;
    id?: number;
    link?: string;
    preview?: string;
    title?: unknown;
    duration?: unknown;
    readable?: unknown;
    artist?: { name?: unknown };
    album?: { id?: number; link?: string };
  };
  if (!payload.id || !payload.link) return { status: 'not_found' };

  // Normalize empty/non-string preview to null, validate HTTPS.
  const rawPreview =
    typeof payload.preview === 'string' ? payload.preview.trim() : '';
  const previewUrl = rawPreview?.startsWith('https://') ? rawPreview : null;
  const durationSeconds = payload.duration;
  const durationMs =
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
      ? Math.round(durationSeconds * 1000)
      : undefined;

  return {
    status: 'ok',
    value: {
      ...(typeof payload.isrc === 'string'
        ? { isrc: payload.isrc.trim().toUpperCase() }
        : {}),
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
      ...(durationMs ? { durationMs } : {}),
      ...(typeof payload.readable === 'boolean'
        ? { readable: payload.readable }
        : {}),
    },
  };
}

export async function lookupDeezerByIsrc(
  isrc: string,
  options: ProviderLookupOptions = {}
): Promise<DeezerLookupResult | null> {
  return providerValue(await lookupDeezerByIsrcOutcome(isrc, options));
}

export async function lookupAppleMusicByIsrcOutcome(
  isrc: string,
  options: ProviderLookupOptions = {}
): Promise<ProviderOutcome<AppleMusicLookupResult>> {
  const storefront = options.storefront ?? DEFAULT_APPLE_STOREFRONT;
  const outcome = await readGuardedProviderJson({
    provider: 'apple_music',
    url: `https://itunes.apple.com/lookup?isrc=${encodeURIComponent(isrc)}&country=${storefront}&entity=song`,
    signal: options.signal,
    fetcher: options.fetcher,
    timeoutMs: ISRC_LOOKUP_TIMEOUT_MS,
    health: options.health,
    cacheKey: options.fetcher ? null : undefined,
  });
  noteDegraded('Apple Music', isrc, outcome);
  if (outcome.status !== 'ok') return outcome;

  const payload = outcome.value as {
    results?: Array<Record<string, unknown>>;
  };
  const match = payload.results?.find(
    result => typeof result.trackViewUrl === 'string'
  );
  if (!match || typeof match.trackViewUrl !== 'string') {
    return { status: 'not_found' };
  }

  const rawTrackId = match.trackId;
  const trackId =
    typeof rawTrackId === 'number'
      ? String(rawTrackId)
      : typeof rawTrackId === 'string'
        ? rawTrackId
        : null;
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
    status: 'ok',
    value: {
      url: canonicalUrl,
      ...(typeof match.isrc === 'string'
        ? { isrc: match.isrc.toUpperCase() }
        : {}),
      trackId,
      previewUrl,
      trackName: typeof match.trackName === 'string' ? match.trackName : null,
      artistName:
        typeof match.artistName === 'string' ? match.artistName : null,
    },
  };
}

export async function lookupAppleMusicByIsrc(
  isrc: string,
  options: ProviderLookupOptions = {}
): Promise<AppleMusicLookupResult | null> {
  return providerValue(await lookupAppleMusicByIsrcOutcome(isrc, options));
}

export async function lookupSpotifyByIsrcOutcome(
  isrc: string,
  options: ProviderLookupOptions = {}
): Promise<ProviderOutcome<SpotifyLookupResult>> {
  const market = options.market ?? 'US';
  // The client owns the breaker, the retry budget and the request timeout.
  return readThroughProviderCache({
    key: `spotify:isrc:${isrc}:${market}`,
    signal: options.signal,
    load: async (): Promise<ProviderOutcome<SpotifyLookupResult>> => {
      // No credentials in this deploy is not a provider failure.
      if (!isSpotifyAvailable()) return { status: 'skipped' } as const;
      try {
        const payload = await spotifyClient.requestJson<{
          tracks?: {
            items?: Array<{
              id: string;
              preview_url: string | null;
              name?: string;
              artists?: { name?: string }[];
              external_ids?: { isrc?: string };
              external_urls?: { spotify?: string };
            }>;
          };
        }>(
          `/search?q=${encodeURIComponent('isrc:' + isrc)}&type=track&limit=1&market=${encodeURIComponent(market)}`
        );
        const match = payload.tracks?.items?.[0];
        if (!match?.id) return { status: 'not_found' } as const;
        const previewUrl =
          typeof match.preview_url === 'string' &&
          match.preview_url.startsWith('https://')
            ? match.preview_url
            : null;
        return {
          status: 'ok',
          value: {
            isrc: match.external_ids?.isrc?.toUpperCase(),
            trackName: match.name,
            artistName: match.artists?.[0]?.name,
            url: match.external_urls?.spotify ?? buildSpotifyTrackUrl(match.id),
            trackId: match.id,
            previewUrl,
          },
        } as const;
      } catch (error) {
        if (options.signal?.aborted) return { status: 'aborted' } as const;
        const status = (error as { status?: unknown } | null)?.status;
        if (status === 429) {
          // The client parses Retry-After; carry it so callers can back off.
          const retryAfterMs = retryAfterFromError(error);
          return { status: 'rate_limited', retryAfterMs } as const;
        }
        return {
          status: 'upstream_error',
          httpStatus: typeof status === 'number' ? status : null,
        } as const;
      }
    },
  });
}

export async function lookupSpotifyByIsrc(
  isrc: string,
  options: ProviderLookupOptions = {}
): Promise<SpotifyLookupResult | null> {
  return providerValue(await lookupSpotifyByIsrcOutcome(isrc, options));
}
