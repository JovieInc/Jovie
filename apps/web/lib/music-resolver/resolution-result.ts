import type {
  InHouseEntityKind,
  InHouseResolution,
  ResolutionCandidate,
  ResolvedArtistMetadata,
  ResolvedDspLink,
} from './in-house-contracts';
import type { ProviderHealth } from './provider-outcome';

/**
 * How a resolution's status is decided. `finish` collapses links to one per
 * provider; `withProviderStatus` is the honesty gate, because `no_match` is a
 * claim about the world and is only earned when every provider answered.
 */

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
  candidates: readonly ResolutionCandidate[] = []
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
    confidence,
    provenance: Object.fromEntries(
      unique.map(link => [link.provider, link.provenance])
    ),
    candidateCount: Math.max(candidates.length, unique.length),
    ...(entity.artistMetadata ? { artistMetadata: entity.artistMetadata } : {}),
  };
}

/**
 * A resolution with no evidence says `no_match`, which is a claim about the
 * world. If any provider leg failed, we never earned that claim: report
 * `upstream_error` so a caller retries instead of trusting a false absence.
 */
export function withProviderStatus(
  resolution: InHouseResolution,
  health: ProviderHealth | undefined
): InHouseResolution {
  if (!health) return resolution;
  const providerStatus = health.statuses();
  const status =
    resolution.status === 'no_match' && health.degraded()
      ? 'upstream_error'
      : resolution.status;
  return Object.keys(providerStatus).length === 0
    ? { ...resolution, status }
    : { ...resolution, status, providerStatus };
}
