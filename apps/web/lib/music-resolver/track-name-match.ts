import type { CatalogTrack, InHouseSources } from './in-house-contracts';
import { readIsrcUrlRels } from './in-house-result';
import {
  AUTO_MATCH_CONFIDENCE,
  scoreCatalogMatch,
  usableDuration,
} from './match-confidence';
import { classifyCatalogVersion } from './version-classifier';

type NameQuery = { readonly title: string; readonly artist: string };

export function searchTrackEvidence(
  row: Record<string, unknown>,
  provider: 'apple' | 'deezer'
) {
  const advisory =
    provider === 'apple' && row.trackExplicitness === 'cleaned'
      ? 'clean'
      : (
            provider === 'apple'
              ? row.trackExplicitness === 'explicit'
              : row.explicit_lyrics === true
          )
        ? 'explicit'
        : undefined;
  const versionLabel =
    provider === 'deezer' && typeof row.title_version === 'string'
      ? row.title_version
      : undefined;
  return {
    advisory,
    versionLabel,
    durationMs:
      provider === 'apple'
        ? usableDuration(row.trackTimeMillis)
        : usableDuration(row.duration, 1_000),
  } satisfies Partial<CatalogTrack>;
}

export function assessTrackSearch(
  query: NameQuery,
  hits: readonly CatalogTrack[]
) {
  const assessments = hits.map(hit => ({
    hit,
    score: scoreCatalogMatch('track', query, hit),
  }));
  const matches = assessments
    .filter(({ score }) => score.rejectReason === null)
    .sort((a, b) => b.score.confidence - a.score.confidence);
  const anchor = matches[0]?.hit;
  const candidates = (matches.length ? matches : assessments)
    .filter(({ score }) => score.rejectReason !== 'artist_conflict')
    .map(({ hit }) => ({ title: hit.title, artist: hit.artist, url: hit.url }));
  const codes = new Set(
    matches.flatMap(({ hit }) => (hit.isrc ? [hit.isrc.toUpperCase()] : []))
  );
  const isrc = codes.size === 1 ? ([...codes][0] ?? null) : null;
  if (
    !anchor ||
    codes.size > 1 ||
    matches.some(
      ({ hit, score }) =>
        !trackEvidenceAgrees(query, anchor, hit) ||
        (hit.url !== anchor.url &&
          !(
            isrc &&
            hit.isrc?.toUpperCase() === isrc &&
            anchor.isrc?.toUpperCase() === isrc
          ) &&
          (hit.provider === anchor.provider ||
            !hasNameAndDurationAgreement(query, anchor, hit) ||
            !score.reasons.includes('artist_exact')))
    ) ||
    matches.some(
      ({ hit }) =>
        !hit.isrc &&
        matches.some(
          ({ hit: other }) =>
            other.provider === hit.provider && other.url !== hit.url
        )
    )
  ) {
    return { anchor: null, isrc: null, tracks: [], candidates };
  }
  return { anchor, isrc, tracks: matches.map(({ hit }) => hit), candidates };
}

function trackEvidenceAgrees(
  query: NameQuery,
  anchor: CatalogTrack,
  hit: CatalogTrack
) {
  const from = classifyCatalogVersion(anchor);
  const candidate = classifyCatalogVersion(hit);
  const wanted = from.facets;
  const found = candidate.facets;
  if (
    (wanted.has('clean') && found.has('explicit')) ||
    (wanted.has('explicit') && found.has('clean'))
  )
    return false;
  for (const [facet, detail] of from.details) {
    const other = candidate.details.get(facet);
    if (other && other !== detail) return false;
  }
  const evidence = {
    ...query,
    isrc: anchor.isrc,
    durationMs: anchor.durationMs,
  };
  return scoreCatalogMatch('track', evidence, hit).rejectReason === null;
}

function hasNameAndDurationAgreement(
  query: NameQuery,
  anchor: CatalogTrack,
  hit: CatalogTrack
) {
  const score = scoreCatalogMatch(
    'track',
    { ...query, durationMs: anchor.durationMs },
    hit
  );
  return (
    score.reasons.includes('duration_agreement') &&
    score.reasons.includes('title_exact') &&
    score.reasons.includes('artist_exact')
  );
}

export async function scoreTrackSearch(
  query: NameQuery,
  match: ReturnType<typeof assessTrackSearch>,
  sources: InHouseSources,
  territory: string
) {
  const { anchor, isrc, tracks } = match;
  if (!anchor) return null;
  const [byIsrc, relLookup] = isrc
    ? await Promise.all([
        sources.trackByIsrc(isrc, territory),
        sources.urlRelsForIsrc(isrc),
      ])
    : [[], []];
  const musicbrainz = readIsrcUrlRels(relLookup);
  const withheld = byIsrc.filter(hit => hit.provenance === 'deezer_unreadable');
  const compatible = [
    ...tracks,
    ...byIsrc.filter(
      hit =>
        hit.provenance !== 'deezer_unreadable' &&
        hit.isrc?.toUpperCase() === isrc &&
        trackEvidenceAgrees(query, anchor, hit)
    ),
  ];
  const corroboration = new Set(
    compatible
      .filter(hit => isrc && hit.isrc?.toUpperCase() === isrc)
      .map(hit => hit.provider)
  ).size;
  const crossProvider = compatible.find(
    hit =>
      hit.provider !== anchor.provider &&
      ((isrc && hit.isrc?.toUpperCase() === isrc && hit.durationMs) ||
        hasNameAndDurationAgreement(query, anchor, hit))
  );
  const evidence = {
    ...query,
    isrc: corroboration >= 2 ? isrc : null,
    durationMs: crossProvider?.durationMs,
  };
  const score = scoreCatalogMatch(
    'track',
    evidence,
    anchor,
    crossProvider ? 2 : corroboration
  );
  if (
    score.confidence < AUTO_MATCH_CONFIDENCE ||
    (corroboration < 2 &&
      (score.reasons.includes('artist_partial_credit') ||
        score.reasons.includes('artist_folded_or_alias') ||
        score.reasons.includes('title_folded')))
  )
    return null;
  const links = compatible.map(({ provider, url, provenance, confidence }) => ({
    provider,
    url,
    provenance,
    confidence: provenance === 'exact_name' ? score.confidence : confidence,
  }));
  return {
    anchor,
    isrc,
    confidence: score.confidence,
    mbid: musicbrainz.mbid,
    degraded: musicbrainz.degraded,
    links: [
      ...links,
      ...musicbrainz.links,
      ...withheld.map(({ provider, url, provenance, confidence }) => ({
        provider,
        url,
        provenance,
        confidence,
      })),
    ],
  };
}

// Some Apple storefronts omit an ISRC hit. Only fill that gap when a
// duration-checked search independently identifies the exact Spotify edition.
export async function missingAppleTrack(
  direct: CatalogTrack,
  sources: InHouseSources,
  territory: string
) {
  if (direct.provider !== 'spotify' || !direct.isrc || !direct.durationMs)
    return [];
  const hits = await sources
    .searchTracks(direct.artist, direct.title, territory)
    .catch(() => []);
  const match = assessTrackSearch(direct, hits);
  if (match.isrc !== direct.isrc || !match.anchor) return [];
  return match.tracks.filter(
    hit =>
      hit.provider === 'apple_music' &&
      trackEvidenceAgrees(direct, direct, hit) &&
      hasNameAndDurationAgreement(direct, direct, hit)
  );
}
