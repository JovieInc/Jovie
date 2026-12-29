import {
  matchArtistCredits,
  normalizeCatalogName,
  sameCatalogName,
  sameUpc,
} from './catalog-names';
import {
  type CatalogVersionInput,
  catalogVersionsAgree,
  classifyCatalogVersion,
} from './version-classifier';

export const AUTO_MATCH_CONFIDENCE = 0.9;

export interface MatchIdentity extends CatalogVersionInput {
  readonly isrc?: string | null;
  readonly upc?: string | null;
  readonly durationMs?: number;
}

type RejectReason =
  | 'identifier_conflict'
  | 'version_conflict'
  | 'artist_conflict'
  | 'title_conflict'
  | 'duration_conflict';

type MatchReason =
  | 'isrc_exact'
  | 'upc_exact'
  | 'title_exact'
  | 'title_folded'
  | 'artist_exact'
  | 'artist_folded_or_alias'
  | 'artist_partial_credit'
  | 'version_compatible'
  | 'duration_agreement'
  | 'cross_dsp_consensus';

function foldLatin(value: string): string {
  return normalizeCatalogName(value)
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/[łøđæœß]/gu, letter => {
      const folded: Record<string, string> = {
        ł: 'l',
        ø: 'o',
        đ: 'd',
        æ: 'ae',
        œ: 'oe',
        ß: 'ss',
      };
      return folded[letter] ?? letter;
    });
}

function trackCode(track: MatchIdentity): string | null {
  return track.isrc?.trim().toUpperCase() || null;
}

export function usableDuration(value: unknown, factor = 1): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value * factor
    : undefined;
}

/** Same band scoreCatalogMatch calls duration_agreement. A missing side is not agreement. */
export function durationsAgree(
  expectedMs: number | undefined,
  observedMs: number | undefined
): boolean {
  const expected = usableDuration(expectedMs);
  const observed = usableDuration(observedMs);
  if (!expected || !observed) return false;
  return Math.abs(expected - observed) <= Math.max(2_000, 0.02 * expected);
}

export function scoreCatalogMatch(
  kind: 'track' | 'album',
  query: MatchIdentity,
  candidate: MatchIdentity,
  independentProviders = 1
): {
  readonly confidence: number;
  readonly reasons: readonly MatchReason[];
  readonly rejectReason: RejectReason | null;
} {
  const reasons: MatchReason[] = [];
  const reject = (rejectReason: RejectReason) => ({
    confidence: 0,
    reasons,
    rejectReason,
  });
  const a = kind === 'track' ? trackCode(query) : query.upc;
  const b = kind === 'track' ? trackCode(candidate) : candidate.upc;
  const identifierExact = Boolean(
    a && b && (kind === 'track' ? a === b : sameUpc(a, b))
  );
  if (a && b && !identifierExact) return reject('identifier_conflict');
  if (identifierExact)
    reasons.push(kind === 'track' ? 'isrc_exact' : 'upc_exact');

  const wanted = classifyCatalogVersion(query);
  const found = classifyCatalogVersion(candidate);
  let weight = -7.5 + (identifierExact ? 2.4 : 0);
  const queryArtist = [query.artist, ...wanted.guests].join(', ');
  const candidateArtist = [candidate.artist, ...found.guests].join(', ');
  const candidateCredits = candidate.artists?.length
    ? [...candidate.artists, ...found.guests]
    : undefined;
  const artistMatch = matchArtistCredits(
    queryArtist,
    candidateArtist,
    candidateCredits
  );
  if (artistMatch === 'exact') {
    reasons.push('artist_exact');
    weight += 5;
  } else if (artistMatch === 'credit') {
    reasons.push('artist_partial_credit');
    weight += 2.8;
  } else if (
    (foldLatin(queryArtist) &&
      foldLatin(queryArtist) === foldLatin(candidateArtist)) ||
    candidate.artistAliases?.some(alias => sameCatalogName(queryArtist, alias))
  ) {
    reasons.push('artist_folded_or_alias');
    weight += 3.1;
  } else {
    return reject('artist_conflict');
  }

  if (!catalogVersionsAgree(wanted, found)) return reject('version_conflict');
  reasons.push('version_compatible');
  weight += 1.5;

  if (sameCatalogName(wanted.title, found.title)) {
    reasons.push('title_exact');
    weight += 5;
  } else if (
    foldLatin(wanted.title) &&
    foldLatin(wanted.title) === foldLatin(found.title)
  ) {
    reasons.push('title_folded');
    weight += 3.6;
  } else {
    return reject('title_conflict');
  }

  const expected = usableDuration(query.durationMs);
  const observed = usableDuration(candidate.durationMs);
  if (kind === 'track' && expected && observed) {
    const delta = Math.abs(expected - observed);
    if (delta >= Math.max(10_000, 0.1 * expected))
      return reject('duration_conflict');
    if (delta <= Math.max(2_000, 0.02 * expected)) {
      reasons.push('duration_agreement');
      weight += 0.5;
    }
  }
  if (
    independentProviders >= 2 &&
    (identifierExact ||
      (reasons.includes('duration_agreement') &&
        reasons.includes('title_exact') &&
        reasons.includes('artist_exact')))
  ) {
    reasons.push('cross_dsp_consensus');
    weight += 1;
  }

  return {
    confidence: 1 / (1 + Math.exp(-weight)),
    reasons,
    rejectReason: null,
  };
}
