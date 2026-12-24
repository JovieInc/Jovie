import { catalogUrlTarget } from '@/lib/music-resolver/catalog-url';
import { normalizeIsrc } from '@/lib/youtube-library/isrc';
import { LINK_QUERY_MAX } from './contract';

export { normalizeIsrc } from '@/lib/youtube-library/isrc';

export type ParsedLinkInput =
  | {
      readonly kind: 'track';
      readonly source: 'url';
      readonly url: string;
      readonly providerKey: string | null;
    }
  | { readonly kind: 'track'; readonly source: 'isrc'; readonly isrc: string }
  | { readonly kind: 'track'; readonly source: 'text'; readonly query: string }
  | {
      readonly kind: 'album';
      readonly source: 'url';
      readonly url: string;
      readonly providerKey: string;
    }
  | { readonly kind: 'album'; readonly source: 'upc'; readonly upc: string }
  | { readonly kind: 'artist'; readonly source: 'url'; readonly url: string }
  | { readonly kind: 'artist'; readonly source: 'text'; readonly query: string }
  | {
      readonly kind: 'invalid';
      readonly code: 'UNSUPPORTED_INPUT';
    };

function invalid(): ParsedLinkInput {
  return { kind: 'invalid', code: 'UNSUPPORTED_INPUT' };
}

/** GTIN-12 (UPC-A), GTIN-13 (EAN), and GTIN-14 album codes. */
const UPC = /^\d{12,14}$/;

/**
 * Stable dedupe identity for a DSP URL. Track albums and artists keep their own
 * scopes so one release never collides with the artist that made it.
 */
export function providerKeyForUrl(value: string): string | null {
  const target = catalogUrlTarget(value);
  if (target) return target.providerKey;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'open.spotify.com' || host.endsWith('.spotify.com')) {
    const artist = /^\/(?:intl-[a-z]{2}\/)?artist\/([A-Za-z0-9]{22})\/?$/.exec(
      url.pathname
    );
    if (artist) return `artist:spotify:${artist[1]}`;
  }
  if (host === 'music.apple.com' || host === 'itunes.apple.com') {
    const artist = /^\/[a-z]{2}\/artist\/(?:[^/]+\/)?(\d+)\/?$/.exec(
      url.pathname
    );
    if (artist) return `artist:apple_music:${artist[1]}`;
  }
  return null;
}

/**
 * Every dedupe identity a link answers to: its own key plus the key of each
 * catalog URL it lists. One listed provider id means one recording.
 */
export function providerKeysForLink(link: {
  readonly providerKey?: string | null;
  readonly providers: readonly { readonly url: string }[];
}): string[] {
  const keys = [
    link.providerKey ?? null,
    ...link.providers.map(provider => providerKeyForUrl(provider.url)),
  ].filter((key): key is string => Boolean(key));
  return [...new Set(keys)];
}

export interface ProviderKeyParts {
  readonly scope: 'track' | 'album' | 'artist';
  readonly provider: string;
  readonly id: string;
}

/** Split a dedupe key; ids are catalog ids, so they never carry SQL wildcards. */
export function providerKeyParts(key: string): ProviderKeyParts | null {
  const match =
    /^(?:(album|artist):)?(spotify|apple_music|deezer):([A-Za-z0-9]+)$/.exec(
      key
    );
  if (!match?.[2] || !match[3]) return null;
  const scope =
    match[1] === 'album' || match[1] === 'artist' ? match[1] : 'track';
  return { scope, provider: match[2], id: match[3] };
}

function isArtistUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'open.spotify.com') {
    return /^\/(?:intl-[a-z]{2}\/)?artist\/[A-Za-z0-9]{22}\/?$/.test(
      url.pathname
    );
  }
  if (host === 'music.apple.com') {
    return /^\/[a-z]{2}\/artist\/(?:[^/]+\/)?\d+\/?$/.test(url.pathname);
  }
  return false;
}

function httpsUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return null;
  }
  return url;
}

/**
 * Classify one input. A bare name is an artist (create-link falls back to a
 * song search when no artist has that name). "Artist - Track" is a track.
 * Names never become a link inside this parser. Only DSP families with a
 * catalog verifier (Spotify, Apple Music, Deezer) are accepted URLs; every
 * other advertised-looking URL is unsupported input, not a catalog outage.
 */
export function parseLinkQuery(
  raw: string,
  requested?: 'track' | 'artist'
): ParsedLinkInput {
  const query = raw.trim();
  if (!query || query.length > LINK_QUERY_MAX) return invalid();

  const isrc = normalizeIsrc(query);
  if (isrc) {
    if (requested === 'artist') return invalid();
    return { kind: 'track', source: 'isrc', isrc };
  }

  if (UPC.test(query)) {
    if (requested !== undefined) return invalid();
    return { kind: 'album', source: 'upc', upc: query };
  }

  if (/^[a-z][a-z\d+.-]*:/i.test(query) || query.startsWith('//')) {
    const url = httpsUrl(query);
    if (!url) return invalid();
    const href = url.href;
    if (isArtistUrl(href)) {
      if (requested === 'track') return invalid();
      return { kind: 'artist', source: 'url', url: href };
    }
    const target = catalogUrlTarget(href);
    if (!target || (requested !== undefined && requested !== target.kind))
      return invalid();
    return {
      kind: target.kind,
      source: 'url',
      url: href,
      providerKey: target.providerKey,
    };
  }

  if (
    requested === 'track' ||
    (requested !== 'artist' && query.includes(' - '))
  ) {
    return { kind: 'track', source: 'text', query };
  }
  return { kind: 'artist', source: 'text', query };
}
