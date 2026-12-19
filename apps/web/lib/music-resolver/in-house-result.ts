import type {
  CatalogTrack,
  InHouseEntityKind,
  InHouseResolution,
  ResolutionCandidate,
  ResolvedArtistMetadata,
  ResolvedDspLink,
} from './in-house-contracts';

/** Result shaping shared by the in-house track, album, and artist ladders. */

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
  entityConfidence?: number
): InHouseResolution {
  const byProvider = new Map<string, ResolvedDspLink>();
  for (const link of links) {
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
