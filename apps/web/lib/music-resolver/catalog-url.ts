/**
 * Catalog URLs whose identity Jovie verifies. Spotify, Apple Music and Deezer
 * are read from the provider. YouTube and Tidal are named by a MusicBrainz
 * url-rel confirmed by Apple Music or Spotify. oEmbed is not a catalog source: those identity
 * calls stay rights-blocked. `verified-catalog.ts` implements exactly these
 * sources; every other DSP URL family is unsupported input, never an upstream
 * outage (TIM-10, F1).
 */
export const CATALOG_PROVIDERS = [
  'spotify',
  'apple_music',
  'deezer',
  'youtube',
  'tidal',
] as const;

export type CatalogProvider = (typeof CATALOG_PROVIDERS)[number];

/** Provider API read, or an indexed MusicBrainz url-rel. Never oEmbed. */
export const CATALOG_IDENTITY_SOURCES = {
  spotify: 'provider_catalog',
  apple_music: 'provider_catalog',
  deezer: 'provider_catalog',
  youtube: 'musicbrainz_url',
  tidal: 'musicbrainz_url',
} as const satisfies Record<
  CatalogProvider,
  'provider_catalog' | 'musicbrainz_url'
>;

export type CatalogIdentitySource =
  (typeof CATALOG_IDENTITY_SOURCES)[CatalogProvider];

export function catalogIdentitySource(
  provider: string
): CatalogIdentitySource | null {
  return isCatalogProvider(provider)
    ? CATALOG_IDENTITY_SOURCES[provider]
    : null;
}

export type CatalogEntity = 'track' | 'album';

export interface CatalogUrlTarget {
  readonly provider: CatalogProvider;
  readonly kind: CatalogEntity;
  readonly id: string;
  /** Stable dedupe key. Track keys keep their pre-album `provider:id` shape. */
  readonly providerKey: string;
}

/** A DSP URL Jovie has not implemented a catalog verifier for. */
export class UnsupportedCatalogSourceError extends Error {
  readonly provider: string;

  constructor(provider: string) {
    super(`Catalog URL source unavailable: ${provider}`);
    this.name = 'UnsupportedCatalogSourceError';
    this.provider = provider;
  }
}

export function isCatalogProvider(
  provider: string
): provider is CatalogProvider {
  return (CATALOG_PROVIDERS as readonly string[]).includes(provider);
}

function target(
  provider: CatalogProvider,
  kind: CatalogEntity,
  id: string
): CatalogUrlTarget {
  const scope = kind === 'track' ? '' : 'album:';
  return { provider, kind, id, providerKey: `${scope}${provider}:${id}` };
}

const APPLE_ID = /^[1-9]\d*$/;
const SPOTIFY_PATH = /^\/(track|album)\/([A-Za-z0-9]{22})\/?$/;
const APPLE_PATH = /^\/([a-z]{2})\/(song|album)\/(?:[^/]+\/)?([1-9]\d*)\/?$/;
const DEEZER_PATH = /^\/(?:[a-z]{2}\/)?(track|album)\/([1-9]\d*)\/?$/;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const TIDAL_TRACK = /^\/(?:browse\/)?track\/([1-9]\d*)\/?$/;

function entity(value: string | undefined): CatalogEntity | null {
  return value === 'track' || value === 'album' ? value : null;
}

/**
 * Classify a supported catalog URL into the entity it names. Returns null for
 * every other host, path, and scheme: the caller decides whether that is
 * unsupported input or a malformed request.
 */
export function catalogUrlTarget(value: string): CatalogUrlTarget | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    return null;
  const host = url.hostname.toLowerCase();

  if (host === 'open.spotify.com') {
    // Shared Spotify links may carry a market segment, e.g. /intl-de/track/…
    const segments = url.pathname.split('/');
    if (segments[1]?.startsWith('intl-') && segments[1].length === 7)
      segments.splice(1, 1);
    const match = SPOTIFY_PATH.exec(segments.join('/'));
    const kind = entity(match?.[1]);
    const id = match?.[2];
    return kind && id ? target('spotify', kind, id) : null;
  }

  if (host === 'music.apple.com') {
    const match = APPLE_PATH.exec(url.pathname);
    if (!match) return null;
    const kind = match[2];
    const id = match[3];
    if (!id) return null;
    if (kind === 'album') {
      const trackId = url.searchParams.get('i');
      if (trackId === null) return target('apple_music', 'album', id);
      return APPLE_ID.test(trackId)
        ? target('apple_music', 'track', trackId)
        : null;
    }
    return target('apple_music', 'track', id);
  }

  if (host === 'deezer.com' || host === 'www.deezer.com') {
    const match = DEEZER_PATH.exec(url.pathname);
    const kind = entity(match?.[1]);
    const id = match?.[2];
    return kind && id ? target('deezer', kind, id) : null;
  }

  const youtubeId = youtubeVideoId(url);
  if (youtubeId) return target('youtube', 'track', youtubeId);
  const tidalId = tidalTrackId(url);
  if (tidalId) return target('tidal', 'track', tidalId);

  return null;
}

function youtubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const [id, extra] = url.pathname.split('/').filter(Boolean);
    return id && !extra && YOUTUBE_ID.test(id) ? id : null;
  }
  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    if (url.pathname !== '/watch') return null;
    const id = url.searchParams.get('v');
    return id && YOUTUBE_ID.test(id) ? id : null;
  }
  return null;
}

function tidalTrackId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (!['tidal.com', 'www.tidal.com', 'listen.tidal.com'].includes(host))
    return null;
  return TIDAL_TRACK.exec(url.pathname)?.[1] ?? null;
}

/** Only provider artist identifiers prove equivalence; a matching name cannot. */
export function artistUrlIdentity(value: string): string {
  try {
    const url = new URL(value);
    if (['itunes.apple.com', 'music.apple.com'].includes(url.hostname)) {
      const id = /^\/[a-z]{2}\/artist\/(?:[^/]+\/)?(?:id)?(\d+)\/?$/.exec(
        url.pathname
      )?.[1];
      if (id) return `apple_music:${id}`;
    }
    if (url.hostname === 'open.spotify.com') {
      const artistPath = url.pathname.replace(/^\/intl-([a-z]{2})\//, '/');
      const id = /^\/artist\/([A-Za-z0-9]{22})\/?$/.exec(artistPath)?.[1];
      if (id) return `spotify:${id}`;
    }
    if (url.hostname === 'www.deezer.com' || url.hostname === 'deezer.com') {
      const id = /^\/(?:[a-z]{2}\/)?artist\/(\d+)\/?$/.exec(url.pathname)?.[1];
      if (id) return `deezer:${id}`;
    }
    return `${url.origin}${url.pathname.replace(/\/$/, '')}`;
  } catch {
    return value;
  }
}
