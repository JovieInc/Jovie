import 'server-only';

import {
  matchArtistCredits,
  normalizeCatalogName,
  sameCatalogName,
  sameUpc,
} from './catalog-names';
import {
  artistUrlIdentity,
  catalogUrlTarget,
  UnsupportedCatalogSourceError,
} from './catalog-url';
import { recoverCatalogUrlIsrc } from './catalog-url-isrc';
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
  readIsrcUrlRels,
  territoryOf,
} from './in-house-result';
import { AUTO_MATCH_CONFIDENCE, scoreCatalogMatch } from './match-confidence';
import { mergeSourceDegradation } from './source-degradation';
import {
  assessTrackSearch,
  missingAppleTrack,
  scoreTrackSearch,
} from './track-name-match';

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
 * Confidence follows the entity ladder: an identifier we were given, then an
 * exact ISRC/UPC hit on a DSP we already call, then a MusicBrainz url-rel,
 * then an exact artist-and-title match. A remix, live cut, or second MBID
 * stays ambiguous so a caller can ask for a choice instead of saving it.
 *
 * Only first-party catalogs and MusicBrainz are queried. Link aggregators prohibit competing aggregation.
 */

async function fanOutIsrc(
  sources: InHouseSources,
  isrc: string,
  territory: string,
  seed: readonly ResolvedDspLink[]
): Promise<{
  links: ResolvedDspLink[];
  mbid: string | null;
  degraded: ReturnType<typeof readIsrcUrlRels>['degraded'];
}> {
  const [tracks, rels] = await Promise.all([
    sources.trackByIsrc(isrc, territory),
    sources.urlRelsForIsrc(isrc),
  ]);
  const musicbrainz = readIsrcUrlRels(rels);
  return {
    links: [...seed, ...linksFromTracks(tracks), ...musicbrainz.links],
    mbid: musicbrainz.mbid,
    degraded: musicbrainz.degraded,
  };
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
    const musicbrainz = readIsrcUrlRels(rels);
    const first = tracks[0];
    return finish(
      'track',
      'resolved',
      {
        title: first?.title || null,
        artist: first?.artist || null,
        isrc: query.isrc,
        upc: first?.upc ?? null,
        mbid: musicbrainz.mbid,
      },
      [...linksFromTracks(tracks), ...musicbrainz.links],
      [],
      undefined,
      musicbrainz.degraded
    );
  }
  if ('url' in query) {
    const direct = await sources.trackByUrl(query.url, query.territory);
    if (!direct) return empty('track', 'no_match');
    const seed = linksFromTracks([direct]);
    const recovered =
      direct.isrc ?? (await recoverCatalogUrlIsrc(direct, sources, territory));
    // A recovered ISRC proves the song. Fanning it out emits a different
    // release of that song, which is a wrong link, and those links vanish in
    // the outage that the recovery depended on.
    const fanned = direct.isrc
      ? await fanOutIsrc(sources, direct.isrc, territory, seed)
      : null;
    if (fanned && !fanned.links.some(link => link.provider === 'apple_music')) {
      const apple = await missingAppleTrack(direct, sources, territory);
      fanned.links.push(...linksFromTracks(apple));
    }
    return finish(
      'track',
      'resolved',
      {
        title: direct.title,
        artist: direct.artist,
        isrc: recovered,
        upc: direct.upc,
        mbid: fanned?.mbid ?? null,
      },
      fanned?.links ?? seed,
      [],
      undefined,
      fanned?.degraded ?? []
    );
  }
  if ('text' in query) return resolveTrackText(query, sources, territory);
  return resolveTrackName(
    query,
    await sources.searchTracks(query.artist, query.title, territory),
    sources,
    territory
  );
}

const TEXT_CANDIDATE_LIMIT = 8;

/**
 * Public free-text reads offer choices. Explicit track creation can match
 * one recording spelled out as "title artist" or "artist title".
 */
async function resolveTrackText(
  { text, choicesOnly }: Extract<InHouseQuery, { text: string }>,
  sources: InHouseSources,
  territory: string
): Promise<InHouseResolution> {
  const hits = (await sources.searchTracks('', text, territory)).filter(
    hit => catalogUrlTarget(hit.url)?.kind === 'track'
  );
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
  if (!choicesOnly && spelled.size === 1 && only) {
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
      mbid: scored.mbid,
    },
    scored.links,
    [],
    scored.confidence,
    scored.degraded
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
  if (!('name' in query)) {
    let artist: ArtistCandidate | null | undefined;
    if ('url' in query) {
      const candidates = await sources.artistByUrl(query.url);
      if (candidates.length > 1) return artistChoices(candidates, null);
      artist = candidates[0];
    } else {
      artist = await sources.artistByMbid(query.mbid);
    }
    if (!artist) return empty('artist', 'no_match');
    return finish(
      'artist',
      'resolved',
      {
        title: artist.name || null,
        artist: artist.name || null,
        isrc: null,
        upc: null,
        mbid: artist.mbid ?? ('mbid' in query ? query.mbid : null),
        artistMetadata: artist.metadata,
      },
      artist.links
    );
  }
  const candidates = await sources.artistCandidates(query.name);
  if (sources.artistDegradation && sources.artistDegradation.reason !== 'stale')
    return artistChoices(candidates, query.name);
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

async function loadDefaultSources(
  signal?: AbortSignal
): Promise<InHouseSources> {
  const { createDefaultInHouseSources } = await import('./in-house-sources');
  return createDefaultInHouseSources(signal);
}

export async function resolveInHouse(
  query: InHouseQuery,
  sources?: InHouseSources,
  signal?: AbortSignal
): Promise<InHouseResolution> {
  const kind = query.kind;
  try {
    const active = sources ?? (await loadDefaultSources(signal));
    const resolution =
      query.kind === 'track'
        ? await resolveTrack(query, active)
        : query.kind === 'album'
          ? await resolveAlbum(query, active)
          : await resolveArtist(query, active);
    const degraded = mergeSourceDegradation(
      kind === 'artist' && active.artistDegradation
        ? [active.artistDegradation]
        : resolution.degraded,
      active.health
    );
    const reported = degraded ? { ...resolution, degraded } : resolution;
    return reported.status === 'no_match' && active.health?.degraded()
      ? { ...reported, status: 'upstream_error' }
      : reported;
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
