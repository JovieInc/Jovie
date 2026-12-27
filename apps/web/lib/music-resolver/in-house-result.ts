import type {
  CatalogTrack,
  InHouseEntityKind,
  InHouseResolution,
  IsrcUrlRelLookup,
  MusicSourceDegradation,
  ResolutionCandidate,
  ResolvedArtistMetadata,
  ResolvedDspLink,
} from './in-house-contracts';

/** Result shaping shared by the in-house track, album, and artist ladders. */

function isResolvedLinkList(
  value: readonly ResolvedDspLink[] | IsrcUrlRelLookup
): value is readonly ResolvedDspLink[] {
  return Array.isArray(value);
}

export function readIsrcUrlRels(
  value: readonly ResolvedDspLink[] | IsrcUrlRelLookup
): IsrcUrlRelLookup {
  if (isResolvedLinkList(value)) {
    return { links: value, mbid: null, degraded: [] };
  }
  return value;
}

export function territoryOf(query: { readonly territory?: string }): string {
  return query.territory ?? 'US';
}

export function empty(
  kind: InHouseEntityKind,
  status: InHouseResolution['status'],
  candidateCount = 0
): InHouseResolution {
  return {
    status,
    kind,
    title: null,
    artist: null,
    isrc: null,
    upc: null,
    mbid: null,
    links: [],
    candidates: [],
    confidence: 0,
    provenance: {},
    candidateCount,
  };
}

function deezerTrackId(url: string): string | null {
  try {
    return /\/track\/(\d+)\/?$/.exec(new URL(url).pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * A MusicBrainz Deezer url-rel is not an identity. Emit it only when Deezer's
 * own ISRC lookup returned that same playable track. An unreadable lookup is
 * still the canonical track: do not substitute a different url-rel.
 */
export function dropUnverifiedDeezerRels(
  links: readonly ResolvedDspLink[]
): ResolvedDspLink[] {
  const withheld = links.find(link => link.provenance === 'deezer_unreadable');
  const verified = links.find(
    link => link.provider === 'deezer' && link.provenance === 'deezer_isrc'
  );
  const checked = withheld != null || verified != null;
  const canonical = deezerTrackId(withheld?.url ?? verified?.url ?? '');
  return links.filter(link => {
    if (link.provenance === 'deezer_unreadable') return false;
    if (link.provider !== 'deezer' || link.provenance !== 'musicbrainz_url_rel')
      return true;
    if (!checked) return true;
    return canonical != null && deezerTrackId(link.url) === canonical;
  });
}

export function finish(
  kind: InHouseEntityKind,
  status: InHouseResolution['status'],
  entity: {
    readonly title: string | null;
    readonly artist: string | null;
    readonly isrc: string | null;
    readonly upc: string | null;
    readonly mbid: string | null;
    readonly artistMetadata?: ResolvedArtistMetadata;
  },
  links: readonly ResolvedDspLink[],
  candidates: readonly ResolutionCandidate[] = [],
  entityConfidence?: number,
  degraded: readonly MusicSourceDegradation[] = []
): InHouseResolution {
  const byProvider = new Map<string, ResolvedDspLink>();
  for (const link of dropUnverifiedDeezerRels(links)) {
    const current = byProvider.get(link.provider);
    if (!current || link.confidence > current.confidence) {
      byProvider.set(link.provider, link);
    }
  }
  const unique = [...byProvider.values()].sort((a, b) =>
    a.provider.localeCompare(b.provider)
  );
  const confidence = unique.reduce(
    (max, link) => Math.max(max, link.confidence),
    0
  );
  return {
    status:
      unique.length === 0 &&
      status === 'resolved' &&
      !(kind === 'artist' && entity.mbid)
        ? 'no_match'
        : status,
    kind,
    title: entity.title,
    artist: entity.artist,
    isrc: entity.isrc,
    upc: entity.upc,
    mbid: entity.mbid,
    links: unique,
    candidates,
    confidence: unique.length ? (entityConfidence ?? confidence) : confidence,
    provenance: Object.fromEntries(
      unique.map(link => [link.provider, link.provenance])
    ),
    candidateCount: Math.max(candidates.length, unique.length),
    ...(degraded.length ? { degraded } : {}),
    ...(entity.artistMetadata ? { artistMetadata: entity.artistMetadata } : {}),
  };
}

export function linkFromCatalog(item: {
  readonly provider: string;
  readonly url: string;
  readonly provenance: string;
  readonly confidence: number;
}): ResolvedDspLink {
  return {
    provider: item.provider,
    url: item.url,
    provenance: item.provenance,
    confidence: item.confidence,
  };
}

export function linksFromTracks(
  tracks: readonly CatalogTrack[]
): ResolvedDspLink[] {
  return tracks.map(track => ({
    provider: track.provider,
    url: track.url,
    provenance: track.provenance,
    confidence: track.confidence,
  }));
}
