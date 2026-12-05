/**
 * Fetch-layer replay for the smart link eval (JOV-16519).
 *
 * The engine's provider calls are made with global fetch inside its default
 * source adapter, so the eval records and replays at that layer and leaves the
 * engine untouched. Recordings keep IDs, URLs and the identity fields the
 * engine reads; full provider responses are never stored (the repo is public).
 */

/** Hosts the engine calls, mapped to the provider an outage takes down. */
export const PROVIDER_HOSTS = Object.freeze({
  spotify: ['api.spotify.com', 'accounts.spotify.com'],
  apple_music: ['itunes.apple.com', 'api.music.apple.com'],
  deezer: ['api.deezer.com'],
  musicbrainz: ['musicbrainz.org'],
  youtube: ['www.youtube.com', 'youtube.com', 'music.youtube.com'],
  tidal: ['api.tidal.com', 'openapi.tidal.com', 'tidal.com'],
});

export const OUTAGE_PROVIDERS = Object.freeze(Object.keys(PROVIDER_HOSTS));

export function providerForHost(hostname) {
  const host = hostname.toLowerCase();
  for (const [provider, hosts] of Object.entries(PROVIDER_HOSTS)) {
    if (hosts.some(item => host === item || host.endsWith(`.${item}`))) {
      return provider;
    }
  }
  return null;
}

/** One stable key per request: method, then the URL with sorted parameters. */
export function replayKey(rawUrl, method = 'GET') {
  const url = new URL(rawUrl);
  const params = [...url.searchParams.entries()].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const query = params
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return `${method.toUpperCase()} ${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
}

function pick(source, keys) {
  if (!source || typeof source !== 'object') return undefined;
  const out = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function minimizeDeezerTrack(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.error) return { error: pick(body.error, ['type', 'code']) };
  return {
    ...pick(body, ['id', 'type', 'readable', 'title', 'isrc', 'link']),
    ...(body.artist ? { artist: pick(body.artist, ['id', 'name']) } : {}),
    ...(body.album ? { album: pick(body.album, ['id', 'link']) } : {}),
  };
}

function minimizeDeezerSearch(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  return { data: rows.map(minimizeDeezerTrack) };
}

const APPLE_ROW_KEYS = [
  'wrapperType',
  'kind',
  'collectionType',
  'trackId',
  'collectionId',
  'artistId',
  'trackName',
  'collectionName',
  'artistName',
  'trackViewUrl',
  'collectionViewUrl',
  'artistLinkUrl',
  'isrc',
];

function minimizeApple(body) {
  const rows = Array.isArray(body?.results) ? body.results : [];
  return {
    resultCount: rows.length,
    results: rows.map(row => pick(row, APPLE_ROW_KEYS)),
  };
}

function minimizeArtistCredit(credits) {
  return Array.isArray(credits)
    ? credits.map(credit => ({
        name: credit?.name,
        ...(credit?.artist
          ? { artist: pick(credit.artist, ['id', 'name']) }
          : {}),
      }))
    : undefined;
}

function minimizeMusicBrainz(pathname, body) {
  if (!body || typeof body !== 'object') return null;
  if (pathname.startsWith('/ws/2/isrc/')) {
    return {
      recordings: (body.recordings ?? []).map(recording => ({
        ...pick(recording, ['id', 'title']),
        'artist-credit': minimizeArtistCredit(recording['artist-credit']),
      })),
    };
  }
  const relations = Array.isArray(body.relations)
    ? body.relations
        .filter(relation => relation?.url?.resource)
        .map(relation => ({
          type: relation.type,
          ended: Boolean(relation.ended),
          url: { resource: relation.url.resource },
        }))
    : undefined;
  return {
    ...pick(body, ['id', 'title', 'name', 'resource']),
    ...(relations ? { relations } : {}),
  };
}

/** Reduce a provider response to the fields the engine reads. */
export function minimizeResponse(rawUrl, body) {
  const url = new URL(rawUrl);
  const host = url.hostname;
  if (host === 'api.deezer.com') {
    return url.pathname.startsWith('/search')
      ? minimizeDeezerSearch(body)
      : minimizeDeezerTrack(body);
  }
  if (host === 'itunes.apple.com') return minimizeApple(body);
  if (host === 'musicbrainz.org') {
    return minimizeMusicBrainz(url.pathname, body);
  }
  // Unknown hosts are not stored at all.
  return null;
}
