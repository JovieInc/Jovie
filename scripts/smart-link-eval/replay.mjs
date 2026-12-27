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
    ...pick(body, [
      'id',
      'type',
      'readable',
      'title',
      'isrc',
      'link',
      'duration',
    ]),
    ...(body.artist ? { artist: pick(body.artist, ['id', 'name']) } : {}),
    ...(body.album ? { album: pick(body.album, ['id', 'link']) } : {}),
  };
}

function minimizeDeezerSearch(body) {
  // A quota or edge body has no `data` array. Keeping the error code stops a
  // 403 from being stored as an empty catalog.
  if (body?.error) return { error: pick(body.error, ['type', 'code']) };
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
  'trackTimeMillis',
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

function minimizeIsrcs(value) {
  if (!Array.isArray(value)) return undefined;
  const codes = value.filter(item => typeof item === 'string' && item);
  return codes.length > 0 ? codes : undefined;
}

function minimizeAliases(aliases) {
  if (!Array.isArray(aliases)) return undefined;
  const kept = [];
  for (const alias of aliases) {
    if (!alias || typeof alias.name !== 'string' || !alias.name.trim())
      continue;
    kept.push({
      name: alias.name,
      ...(typeof alias.type === 'string' ? { type: alias.type } : {}),
      ...(alias.ended === true ? { ended: true } : {}),
    });
  }
  return kept.length > 0 ? kept : undefined;
}

function minimizeRelations(relations) {
  if (!Array.isArray(relations)) return undefined;
  const kept = [];
  for (const relation of relations) {
    if (relation?.url?.resource) {
      kept.push({
        type: relation.type,
        ended: Boolean(relation.ended),
        url: { resource: relation.url.resource },
      });
      continue;
    }
    const id = relation?.recording?.id;
    if (typeof id !== 'string' || !id) continue;
    kept.push({ ended: Boolean(relation.ended), recording: { id } });
  }
  return kept.length > 0 ? kept : undefined;
}

function minimizeUrlHit(hit) {
  if (!hit || typeof hit !== 'object') return null;
  const relations = minimizeRelations(hit.relations);
  const resource = typeof hit.resource === 'string' ? hit.resource : undefined;
  if (!resource && !relations) return null;
  return {
    ...(resource ? { resource } : {}),
    ...(relations ? { relations } : {}),
  };
}

function minimizeMusicBrainz(pathname, body) {
  if (!body || typeof body !== 'object') return null;
  if (pathname.startsWith('/ws/2/isrc/')) {
    return {
      recordings: (body.recordings ?? []).map(recording => {
        const relations = minimizeRelations(recording.relations);
        return {
          ...pick(recording, ['id', 'title']),
          'artist-credit': minimizeArtistCredit(recording['artist-credit']),
          ...(relations ? { relations } : {}),
        };
      }),
    };
  }
  if (pathname.startsWith('/ws/2/url')) {
    const urls = Array.isArray(body.urls)
      ? body.urls.map(minimizeUrlHit).filter(Boolean)
      : undefined;
    const self = body.resource ? minimizeUrlHit(body) : null;
    if (urls) return { ...(self ?? {}), urls };
    return self;
  }
  const relations = minimizeRelations(body.relations);
  const isrcs = minimizeIsrcs(body.isrcs);
  const credits = body['artist-credit'];
  const aliases = minimizeAliases(body.aliases);
  return {
    ...pick(body, ['id', 'title', 'name', 'resource', 'length']),
    ...(isrcs ? { isrcs } : {}),
    ...(credits ? { 'artist-credit': minimizeArtistCredit(credits) } : {}),
    ...(aliases ? { aliases } : {}),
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
