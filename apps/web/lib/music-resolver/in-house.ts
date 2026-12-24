import 'server-only';

import {
  matchArtistCredits,
  normalizeCatalogName,
  sameCatalogName,
  sameUpc,
} from './catalog-names';
import {
  artistUrlIdentity,
  UnsupportedCatalogSourceError,
} from './catalog-url';
import {
  type ArtistCandidate,
  type CatalogAlbum,
  type CatalogTrack,
  type InHouseQuery,
  type InHouseResolution,
  type InHouseSources,
  type ResolvedDspLink,
} from './in-house-contracts';
import {
  empty,
  finish,
  linkFromCatalog,
  linksFromTracks,
  territoryOf,
} from './in-house-result';
import { AUTO_MATCH_CONFIDENCE, scoreCatalogMatch } from './match-confidence';
import { assessTrackSearch, scoreTrackSearch } from './track-name-match';

export { normalizeCatalogName, sameCatalogName } from './catalog-names';
export type {
  ArtistCandidate,
  CatalogAlbum,
  CatalogTrack,
  InHouseEntityKind,
  InHouseQuery,
  InHouseResolution,
  InHouseSources,
  ResolutionCandidate,
  ResolvedDspLink,
} from './in-house-contracts';
export { PROVENANCE_CONFIDENCE } from './in-house-contracts';

/**
 * Cross-DSP resolver (JOV-7323).
 *
 * Confidence follows the entity ladder: an identifier we were given, then an
 * exact ISRC/UPC hit on a DSP we already call, then a MusicBrainz url-rel,
 * then an exact artist-and-title match. A remix, live cut, or second MBID
 * stays ambiguous so a caller can ask for a choice instead of saving it.
 *
 * Sources are Spotify, Apple Music, Deezer, and MusicBrainz. A third-party
 * link aggregator is not called: its terms restrict use to build a competing
 * aggregation service.
 */

async function fanOutIsrc(
  sources: InHouseSources,
  isrc: string,
  territory: string,
  seed: readonly ResolvedDspLink[]
): Promise<ResolvedDspLink[]> {
  const [tracks, rels] = await Promise.all([
    sources.trackByIsrc(isrc, territory),
    sources.urlRelsForIsrc(isrc),
  ]);
  return [...seed, ...linksFromTracks(tracks), ...rels];
}

/**
 * An Apple catalog row often has the song and no ISRC, so the URL cannot fan
 * out. Adopt an ISRC only when the indexed URL recording and a duration-checked
 * search agree, or one of them abstains. A disagreement abstains.
 */
async function isrcForUrlIdentity(
  direct: CatalogTrack,
  sources: InHouseSources,
  territory: string
): Promise<string | null> {
  const [fromUrl, fromSearch] = await Promise.all([
    recordedUrlIsrc(direct, sources),
    isrcFromCatalogSearch(direct, sources, territory),
  ]);
  if (fromUrl && fromSearch && fromUrl !== fromSearch) return null;
  return fromUrl ?? fromSearch;
}

async function recordedUrlIsrc(
  direct: CatalogTrack,
  sources: InHouseSources
): Promise<string | null> {
  if (!sources.recordingIsrcByUrl) return null;
  try {
    return (
      (await sources.recordingIsrcByUrl(direct.url, {
        artist: direct.artist,
        title: direct.title,
      })) ?? null
    );
  } catch {
    return null;
  }
}

async function isrcFromCatalogSearch(
  direct: CatalogTrack,
  sources: InHouseSources,
  territory: string
): Promise<string | null> {
  if (!direct.durationMs) return null;
  let hits: readonly CatalogTrack[];
  try {
    hits = await sources.searchTracks(direct.artist, direct.title, territory);
  } catch {
    return null;
  }
  const assessed = assessTrackSearch(
    { title: direct.title, artist: direct.artist },
    hits.filter(hit => hit.url !== direct.url)
  );
  if (!assessed.isrc) return null;
  const agreed = assessed.tracks.some(hit => {
    if (hit.isrc?.toUpperCase() !== assessed.isrc) return false;
    const score = scoreCatalogMatch(
      'track',
      {
        title: direct.title,
        artist: direct.artist,
        durationMs: direct.durationMs,
      },
      hit
    );
    return (
      score.rejectReason === null &&
      score.reasons.includes('artist_exact') &&
      score.reasons.includes('title_exact') &&
      score.reasons.includes('duration_agreement')
    );
  });
  return agreed ? assessed.isrc : null;
}

async function resolveTrack(
  query: Extract<InHouseQuery, { kind: 'track' }>,
  sources: InHouseSources
): Promise<InHouseResolution> {
  const territory = territoryOf(query);
  if ('isrc' in query) {
    const [tracks, rels] = await Promise.all([
      sources.trackByIsrc(query.isrc, territory),
      sources.urlRelsForIsrc(query.isrc),
    ]);
    const first = tracks[0];
    return finish(
      'track',
      'resolved',
      {
        title: first?.title || null,
        artist: first?.artist || null,
        isrc: query.isrc,
        upc: first?.upc ?? null,
        mbid: null,
      },
      [...linksFromTracks(tracks), ...rels]
    );
  }
  if ('url' in query) {
    const direct = await sources.trackByUrl(query.url, query.territory);
    if (!direct) return empty('track', 'no_match');
    const seed: ResolvedDspLink[] = [
      {
        provider: direct.provider,
        url: direct.url,
        provenance: direct.provenance,
        confidence: direct.confidence,
      },
    ];
    const isrc =
      direct.isrc ?? (await isrcForUrlIdentity(direct, sources, territory));
    const links = isrc
      ? await fanOutIsrc(sources, isrc, territory, seed)
      : seed;
    return finish(
      'track',
      'resolved',
      {
        title: direct.title,
        artist: direct.artist,
        isrc,
        upc: direct.upc,
        mbid: null,
      },
      links
    );
  }
  if ('text' in query) return resolveTrackText(query.text, sources, territory);
  return resolveTrackName(
    query,
    await sources.searchTracks(query.artist, query.title, territory),
    sources,
    territory
  );
}

const TEXT_CANDIDATE_LIMIT = 8;

/**
 * Free text names no artist, so it only resolves when every hit that spells
 * the query as "title artist" or "artist title" is one song; otherwise every
 * hit is a candidate to choose from.
 */
async function resolveTrackText(
  text: string,
  sources: InHouseSources,
  territory: string
): Promise<InHouseResolution> {
  const hits = await sources.searchTracks('', text, territory);
  if (hits.length === 0) return empty('track', 'no_match');
  const wanted = normalizeCatalogName(text);
  const spelled = new Map<string, { artist: string; title: string }>();
  for (const hit of hits) {
    const title = normalizeCatalogName(hit.title);
    const artist = normalizeCatalogName(hit.artist);
    if (`${title} ${artist}` === wanted || `${artist} ${title}` === wanted)
      spelled.set(`${artist}\u0000${title}`, {
        artist: hit.artist,
        title: hit.title,
      });
  }
  const [only] = spelled.values();
  if (spelled.size === 1 && only) {
    const resolved = await resolveTrackName(only, hits, sources, territory);
    if (resolved.status === 'resolved') return resolved;
  }
  const seen = new Set<string>();
  const candidates = hits
    .filter(hit => !seen.has(hit.url) && Boolean(seen.add(hit.url)))
    .slice(0, TEXT_CANDIDATE_LIMIT)
    .map(hit => ({ title: hit.title, artist: hit.artist, url: hit.url }));
  return finish(
    'track',
    'ambiguous',
    { title: null, artist: null, isrc: null, upc: null, mbid: null },
    [],
    candidates
  );
}

async function resolveTrackName(
  query: { readonly artist: string; readonly title: string },
  hits: readonly CatalogTrack[],
  sources: InHouseSources,
  territory: string
): Promise<InHouseResolution> {
  const match = assessTrackSearch(query, hits);
  if (match.candidates.length === 0)
    return empty('track', 'no_match', hits.length);
  const subject = {
    title: query.title,
    artist: query.artist,
    isrc: null,
    upc: null,
    mbid: null,
  };
  const scored = await scoreTrackSearch(query, match, sources, territory);
  if (!scored)
    return finish('track', 'ambiguous', subject, [], match.candidates);
  return finish(
    'track',
    'resolved',
    {
      title: scored.anchor.title,
      artist: scored.anchor.artist,
      isrc: scored.isrc,
      upc: scored.anchor.upc,
      mbid: null,
    },
    scored.links,
    [],
    scored.confidence
  );
}

/** Every provider album that reports this exact UPC. */
async function albumsForUpc(
  sources: InHouseSources,
  upc: string,
  territory: string
): Promise<CatalogAlbum[]> {
  const found = sources.albumsByUpc
    ? await sources.albumsByUpc(upc, territory)
    : [await sources.albumByUpc(upc, territory)];
  // A source that reports a different UPC for the record never counts.
  return found.filter(
    (album): album is CatalogAlbum =>
      album !== null && (!album.upc || sameUpc(album.upc, upc))
  );
}

async function resolveAlbum(
  query: Extract<InHouseQuery, { kind: 'album' }>,
  sources: InHouseSources
): Promise<InHouseResolution> {
  if ('upc' in query) {
    const albums = await albumsForUpc(sources, query.upc, territoryOf(query));
    const first = albums[0];
    if (!first) return empty('album', 'no_match');
    return finish(
      'album',
      'resolved',
      {
        title: first.title,
        artist: first.artist,
        isrc: null,
        upc: first.upc ?? query.upc,
        mbid: null,
      },
      albums.map(linkFromCatalog)
    );
  }
  if ('url' in query) {
    const album = await sources.albumByUrl(query.url, query.territory);
    if (!album) return empty('album', 'no_match');
    // The pasted album stays the link for its own provider; the UPC finds the
    // same release on the others, as an ISRC does for a track URL.
    const siblings = album.upc
      ? (await albumsForUpc(sources, album.upc, territoryOf(query))).filter(
          sibling => sibling.provider !== album.provider
        )
      : [];
    return finish(
      'album',
      'resolved',
      {
        title: album.title,
        artist: album.artist,
        isrc: null,
        upc: album.upc,
        mbid: null,
      },
      [
        {
          provider: album.provider,
          url: album.url,
          provenance: album.provenance,
          confidence: album.confidence,
        },
        ...siblings.map(linkFromCatalog),
      ]
    );
  }
  const hits = await sources.searchAlbums(
    query.artist,
    query.title,
    territoryOf(query)
  );
  const credited = hits.flatMap(hit => {
    const match = matchArtistCredits(query.artist, hit.artist, hit.artists);
    return match ? [{ hit, match }] : [];
  });
  const matched = credited.filter(
    ({ hit }) => scoreCatalogMatch('album', query, hit).rejectReason === null
  );
  const subject = {
    title: query.title,
    artist: query.artist,
    isrc: null,
    upc: null,
    mbid: null,
  };
  const candidatesOf = (items: readonly CatalogAlbum[]) =>
    items.map(hit => ({ title: hit.title, artist: hit.artist, url: hit.url }));
  if (matched.length === 0) {
    if (credited.length === 0) return empty('album', 'no_match', hits.length);
    return finish(
      'album',
      'ambiguous',
      subject,
      [],
      candidatesOf(credited.map(item => item.hit))
    );
  }
  const exact = matched.map(item => item.hit);
  const upcs = new Set(
    exact.flatMap(hit => (hit.upc ? [hit.upc.replace(/^0+/, '')] : []))
  );
  // Same-name artists with the same title surface as distinct releases:
  // different UPCs, or several URLs on one provider with no UPC to join them.
  const urlsByProvider = new Map<string, Set<string>>();
  for (const hit of exact) {
    const urls = urlsByProvider.get(hit.provider) ?? new Set<string>();
    urls.add(hit.url);
    urlsByProvider.set(hit.provider, urls);
  }
  const duplicateOnProvider = [...urlsByProvider.values()].some(
    urls => urls.size > 1
  );
  if (upcs.size > 1 || (duplicateOnProvider && upcs.size !== 1)) {
    return finish('album', 'ambiguous', subject, [], candidatesOf(exact));
  }
  const knownUpc = exact.find(hit => hit.upc)?.upc ?? null;
  // Identifier evidence: re-resolve by the shared UPC so a second provider
  // independently confirms the same release before any new-source link ships.
  const byUpc =
    knownUpc && sources.albumsByUpc
      ? (await sources.albumsByUpc(knownUpc, territoryOf(query))).filter(
          album =>
            (!album.upc || sameUpc(album.upc, knownUpc)) &&
            scoreCatalogMatch('album', query, album).rejectReason === null
        )
      : [];
  const evidenced = [
    ...byUpc,
    ...exact.filter(hit => hit.upc && sameUpc(hit.upc, knownUpc)),
  ];
  const corroborated = new Set(evidenced.map(hit => hit.provider)).size >= 2;
  const creditOnly = matched.every(item => item.match === 'credit');
  if (creditOnly && !corroborated) {
    return finish('album', 'ambiguous', subject, [], candidatesOf(exact));
  }
  // Spotify and Deezer name hits need that corroboration. Apple search rows
  // predate it and keep the established exact-name path.
  const links = [
    ...(corroborated ? evidenced : []),
    ...exact.filter(hit => hit.provider === 'apple_music' || !hit.upc),
  ];
  const best = exact[0];
  const confidence = best
    ? scoreCatalogMatch(
        'album',
        { ...query, upc: corroborated ? knownUpc : null },
        best,
        corroborated ? 2 : 1
      ).confidence
    : 0;
  if (confidence < AUTO_MATCH_CONFIDENCE)
    return finish('album', 'ambiguous', subject, [], candidatesOf(exact));
  return finish(
    'album',
    'resolved',
    {
      title: exact[0]?.title ?? query.title,
      artist: exact[0]?.artist ?? query.artist,
      isrc: null,
      upc: knownUpc,
      mbid: null,
    },
    links.map(link =>
      linkFromCatalog(
        link.provenance === 'exact_name' ? { ...link, confidence } : link
      )
    ),
    [],
    confidence
  );
}

async function resolveArtist(
  query: Extract<InHouseQuery, { kind: 'artist' }>,
  sources: InHouseSources
): Promise<InHouseResolution> {
  if ('url' in query) {
    const candidates = await sources.artistByUrl(query.url);
    if (candidates.length > 1) return artistChoices(candidates, null);
    const artist = candidates[0];
    if (!artist) return empty('artist', 'no_match');
    return finish(
      'artist',
      'resolved',
      {
        title: artist.name || null,
        artist: artist.name || null,
        isrc: null,
        upc: null,
        mbid: artist.mbid,
        artistMetadata: artist.metadata,
      },
      artist.links
    );
  }
  if ('mbid' in query) {
    const artist = await sources.artistByMbid(query.mbid);
    if (!artist) return empty('artist', 'no_match');
    return finish(
      'artist',
      'resolved',
      {
        title: artist.name,
        artist: artist.name,
        isrc: null,
        upc: null,
        mbid: artist.mbid ?? query.mbid,
        artistMetadata: artist.metadata,
      },
      artist.links
    );
  }
  const candidates = await sources.artistCandidates(query.name);
  const exact = candidates.filter(candidate =>
    sameCatalogName(candidate.name, query.name)
  );
  if (exact.length === 0) return empty('artist', 'no_match', candidates.length);
  const groups = new Map<string, ArtistCandidate[]>();
  for (const candidate of exact) {
    const linkedIdentity = candidate.mbid
      ? null
      : exact.find(
          known =>
            known.mbid &&
            known.links.some(
              link =>
                link.provenance === 'musicbrainz_url_rel' &&
                artistUrlIdentity(link.url) === artistUrlIdentity(candidate.url)
            )
        );
    const key =
      candidate.mbid ??
      linkedIdentity?.mbid ??
      artistUrlIdentity(candidate.url);
    const group = groups.get(key) ?? [];
    group.push(candidate);
    groups.set(key, group);
  }
  if (groups.size > 1)
    return artistChoices(
      [...groups.values()].map(group => group[0]),
      query.name
    );
  const known = exact.find(candidate => candidate.mbid);
  return finish(
    'artist',
    'resolved',
    {
      title: exact[0]?.name ?? query.name,
      artist: exact[0]?.name ?? query.name,
      isrc: null,
      upc: null,
      mbid: known?.mbid ?? null,
      artistMetadata: known?.metadata,
    },
    exact.flatMap(candidate => candidate.links)
  );
}

function artistChoices(
  candidates: readonly ArtistCandidate[],
  name: string | null
): InHouseResolution {
  return finish(
    'artist',
    'ambiguous',
    {
      title: name,
      artist: name,
      isrc: null,
      upc: null,
      mbid: null,
    },
    [],
    candidates.map(candidate => ({
      title: candidate.name,
      artist: candidate.name,
      url: candidate.url,
    }))
  );
}

async function loadDefaultSources(): Promise<InHouseSources> {
  const { createDefaultInHouseSources } = await import('./in-house-sources');
  return createDefaultInHouseSources();
}

export async function resolveInHouse(
  query: InHouseQuery,
  sources?: InHouseSources
): Promise<InHouseResolution> {
  const kind = query.kind;
  try {
    const active = sources ?? (await loadDefaultSources());
    const resolution =
      query.kind === 'track'
        ? await resolveTrack(query, active)
        : query.kind === 'album'
          ? await resolveAlbum(query, active)
          : await resolveArtist(query, active);
    return resolution.status === 'no_match' && active.health?.degraded()
      ? { ...resolution, status: 'upstream_error' }
      : resolution;
  } catch (error) {
    // An unimplemented DSP verifier is unsupported input, not an outage.
    return empty(
      kind,
      error instanceof UnsupportedCatalogSourceError
        ? 'unsupported'
        : 'upstream_error'
    );
  }
}
