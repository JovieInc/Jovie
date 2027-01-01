import {
  JovieInputError,
  JovieRequestError,
  normalizeBaseUrl,
  type ResourceOptions,
  requestJson,
} from './client.js';
import { lookupInput } from './lookup.js';

/**
 * Mirrors `apps/web/lib/music-resolver/degraded-contract.ts`. The CLI ships on
 * its own, so it copies the public `degraded` contract. A clean no-match is
 * an omitted link, not an entry.
 */
export const MUSIC_DEGRADED_SOURCES = [
  'apple_music',
  'deezer',
  'musicbrainz',
  'spotify',
] as const;

export const MUSIC_DEGRADED_REASONS = [
  'unavailable',
  'timeout',
  'rate_limited',
  'stale',
] as const;

export interface MusicResolveDegradation {
  readonly source: (typeof MUSIC_DEGRADED_SOURCES)[number];
  readonly reason: (typeof MUSIC_DEGRADED_REASONS)[number];
}

/** Input classes the resolver can verify; every other URL is unsupported. */
const RESOLVE_UNSUPPORTED_INPUT =
  'Jovie cannot resolve that input. Pass a Spotify, Apple Music, or Deezer track or album URL, an ISRC, a UPC, or an artist name.';

/**
 * Without `--kind`, a Spotify, Apple Music, or Deezer track or album URL reads
 * as that kind; everything else stays an artist read.
 */
function defaultKind(value: string): 'artist' | 'track' | 'album' {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'artist';
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const match =
    host === 'open.spotify.com'
      ? /^\/(?:intl-[a-z]{2}\/)?(track|album)\//i.exec(path)
      : host === 'music.apple.com'
        ? /^\/[a-z]{2}\/(song|album)\//i.exec(path)
        : host === 'deezer.com' || host === 'www.deezer.com'
          ? /^\/(?:[a-z]{2}\/)?(track|album)\//i.exec(path)
          : null;
  const entity = match?.[1]?.toLowerCase();
  if (entity === 'song') return 'track';
  if (entity === 'album')
    return host === 'music.apple.com' && url.searchParams.has('i')
      ? 'track'
      : 'album';
  return entity === 'track' ? 'track' : 'artist';
}

/** Read through the existing public music MCP transport, without credentials. */
export async function resolveMusic(
  input: string,
  flags: {
    readonly kind?: string;
    readonly artist?: string;
    readonly territory?: string;
  } = {},
  options: ResourceOptions = {}
): Promise<unknown> {
  const value = lookupInput(input);
  const kind =
    flags.kind ?? (/^isrc:/i.test(input.trim()) ? 'track' : defaultKind(value));
  if (
    !value ||
    value.length > 500 ||
    !['artist', 'track', 'album'].includes(kind)
  ) {
    throw new JovieInputError(
      'Provide an artist, track, or album input of 1–500 characters.'
    );
  }
  if (
    (flags.artist !== undefined &&
      (!flags.artist.trim() || flags.artist.length > 200)) ||
    (flags.territory !== undefined && !/^[A-Za-z]{2}$/.test(flags.territory))
  ) {
    throw new JovieInputError(
      'Artist must be 1–200 characters; territory must be a two-letter country code.'
    );
  }
  const id = 'jovie-music-resolve';
  const response = (await requestJson(
    '/api/music/mcp',
    options,
    {
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: {
        name: 'resolve',
        arguments: {
          input: value,
          kind,
          ...(flags.artist === undefined
            ? {}
            : { artist: flags.artist.trim() }),
          ...(flags.territory === undefined
            ? {}
            : { territory: flags.territory.toUpperCase() }),
        },
      },
    },
    'application/json, text/event-stream',
    // resolve is a read; its POST transport must not cost it the read retries.
    { idempotentRead: true }
  )) as {
    jsonrpc?: string;
    id?: string;
    error?: unknown;
    result?: {
      isError?: boolean;
      structuredContent?: { error?: { code?: unknown; retryable?: unknown } };
    };
  } | null;
  const result = response?.result;
  if (
    response?.jsonrpc !== '2.0' ||
    response.id !== id ||
    response.error ||
    !result?.structuredContent ||
    typeof result.structuredContent !== 'object' ||
    Array.isArray(result.structuredContent)
  ) {
    throw new JovieRequestError(
      'Music resolver returned an invalid MCP response.',
      `${normalizeBaseUrl(options.baseUrl)}/api/music/mcp`,
      undefined,
      undefined,
      undefined,
      'INVALID_RESPONSE',
      false
    );
  }
  if (result.isError || result.structuredContent.error) {
    const error = result.structuredContent.error;
    const code =
      typeof error?.code === 'string' && /^[A-Z_]{1,64}$/.test(error.code)
        ? error.code
        : 'RESOLUTION_FAILED';
    if (code === 'UNSUPPORTED_INPUT')
      throw new JovieInputError(RESOLVE_UNSUPPORTED_INPUT);
    throw new JovieRequestError(
      `Music resolution failed: ${code}`,
      `${normalizeBaseUrl(options.baseUrl)}/api/music/mcp`,
      undefined,
      undefined,
      undefined,
      code,
      error?.retryable === true
    );
  }
  return result.structuredContent;
}
