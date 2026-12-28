import {
  matchPlacementSong,
  parseSongTitle,
} from '@/lib/library/creator-placements/match';
import {
  CsvImportError,
  cleanCsvCell,
  mapCsvHeaders,
  readImportCsv,
} from '@/lib/utils/csv-import';

/**
 * Matches an artist's old release links from another tool to the Jovie page
 * for the same release (JOV-9264). It plans and never writes: old addresses
 * belong to the old tool, so they keep opening there until the artist swaps
 * the link wherever it was posted. No old link is opened or fetched.
 */

export const MAX_OLD_LINK_CSV_BYTES = 1024 * 1024;
export const MAX_OLD_LINK_ROWS = 2_000;

const HEADER_ALIASES = {
  url: [
    'short link',
    'short url',
    'smart link',
    'link url',
    'link',
    'url',
    'old link',
  ],
  title: [
    'title',
    'release title',
    'song title',
    'track title',
    'song',
    'release',
    'link name',
    'name',
  ],
  artist: ['artist', 'artist name', 'artists'],
  upc: ['upc', 'ean', 'barcode'],
  isrc: ['isrc'],
} as const;

export interface OldLink {
  readonly line: number;
  readonly url: string;
  readonly title: string | null;
  readonly artist: string | null;
  readonly upc: string | null;
  readonly isrc: string | null;
}

export type OldLinkRejectReason = 'missing_link' | 'unsafe_link';

export interface OldLinkFile {
  readonly links: readonly OldLink[];
  readonly rejected: readonly {
    readonly line: number;
    readonly reason: OldLinkRejectReason;
  }[];
  readonly duplicateRowCount: number;
}

/** Web links only; the query and fragment can carry tracking or a token. */
function cleanOldUrl(raw: string): string | null {
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
    );
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username ||
      url.password ||
      url.port ||
      !url.hostname.includes('.')
    ) {
      return null;
    }
    return `https://${url.hostname}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export function parseOldLinkCsv(text: string): OldLinkFile {
  const { header, rows } = readImportCsv(text, {
    maxBytes: MAX_OLD_LINK_CSV_BYTES,
    maxRows: MAX_OLD_LINK_ROWS,
  });
  const columns = mapCsvHeaders(header, HEADER_ALIASES);
  if (columns.url === undefined) {
    throw new CsvImportError('No link column found');
  }
  const links = new Map<string, OldLink>();
  const rejected: { line: number; reason: OldLinkRejectReason }[] = [];
  let duplicateRowCount = 0;
  rows.forEach((record, index) => {
    const line = index + 2;
    const get = (field: keyof typeof HEADER_ALIASES, max?: number) => {
      const position = columns[field];
      return position === undefined
        ? null
        : cleanCsvCell(record[position], max);
    };
    const raw = get('url', 2_048);
    const url = raw ? cleanOldUrl(raw) : null;
    if (!url) {
      rejected.push({ line, reason: raw ? 'unsafe_link' : 'missing_link' });
      return;
    }
    if (links.has(url)) {
      duplicateRowCount += 1;
      return;
    }
    const isrc = get('isrc', 32)
      ?.toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    links.set(url, {
      line,
      url,
      title: get('title'),
      artist: get('artist', 200),
      upc: normalizeUpc(get('upc', 32)),
      isrc: isrc && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc) ? isrc : null,
    });
  });
  return { links: [...links.values()], rejected, duplicateRowCount };
}

/** UPC-12, EAN-13 and zero-padded GTIN-14 name the same release. */
export function normalizeUpc(value: string | null): string | null {
  const digits = value?.replace(/\D/g, '').replace(/^0+/, '') ?? '';
  return digits.length >= 8 && digits.length <= 14 ? digits : null;
}

export interface ReleaseForOldLinks {
  readonly id: string;
  readonly title: string;
  readonly upc: string | null;
  readonly isrcs: readonly string[];
  /** Null when the release has no public Jovie page address. */
  readonly jovieUrl: string | null;
}

export type OldLinkMatchKind =
  | 'upc'
  | 'isrc'
  | 'exact_title'
  | 'ambiguous'
  | 'other_artist'
  | 'none';

export interface OldLinkMatch {
  readonly oldUrl: string;
  readonly title: string | null;
  readonly kind: OldLinkMatchKind;
  readonly releaseId: string | null;
  readonly releaseTitle: string | null;
  readonly jovieUrl: string | null;
  readonly candidateReleaseIds: readonly string[];
}

function namesArtist(credit: string | null, artistNames: readonly string[]) {
  if (!credit) return true;
  const words = ` ${parseSongTitle(credit.replace(/[()[\]]/g, ' ')).base} `;
  const known = artistNames
    .map(name => parseSongTitle(name).base)
    .filter(Boolean);
  return known.length === 0 || known.some(name => words.includes(` ${name} `));
}

/**
 * A release code decides. A title is a match only when exactly one release has
 * that title and edition; anything else is listed for the artist to settle.
 */
export function matchOldLink(
  link: OldLink,
  releases: readonly ReleaseForOldLinks[],
  artistNames: readonly string[]
): OldLinkMatch {
  const decide = (
    kind: OldLinkMatchKind,
    release: ReleaseForOldLinks | undefined,
    candidateReleaseIds: readonly string[]
  ): OldLinkMatch => ({
    oldUrl: link.url,
    title: link.title,
    kind,
    releaseId: release?.id ?? null,
    releaseTitle: release?.title ?? null,
    jovieUrl: release?.jovieUrl ?? null,
    candidateReleaseIds,
  });

  const byUpc = link.upc
    ? releases.filter(release => normalizeUpc(release.upc) === link.upc)
    : [];
  if (byUpc.length === 1) {
    return decide('upc', byUpc[0], [byUpc[0]?.id ?? '']);
  }
  const byIsrc = link.isrc
    ? releases.filter(release =>
        release.isrcs.some(isrc => isrc.toUpperCase() === link.isrc)
      )
    : [];
  if (byIsrc.length === 1) {
    return decide('isrc', byIsrc[0], [byIsrc[0]?.id ?? '']);
  }
  if (!namesArtist(link.artist, artistNames)) {
    return decide('other_artist', undefined, []);
  }
  // A recording can sit on a single and an album; the title picks between them.
  const pool = byIsrc.length > 1 ? byIsrc : releases;
  if (!link.title) {
    return byIsrc.length > 1
      ? decide(
          'ambiguous',
          undefined,
          byIsrc.map(release => release.id)
        )
      : decide('none', undefined, []);
  }
  const match = matchPlacementSong(
    { title: link.title, isrc: null },
    pool.map(({ id, title }) => ({ id, title, isrc: null }))
  );
  const suggested =
    match.kind === 'exact_title'
      ? pool.find(release => release.id === match.suggestedRecordingId)
      : undefined;
  // Two different codes mean two different releases, whatever the title says.
  // A release with no code on file cannot disagree.
  const codeDisagrees =
    (link.upc !== null && normalizeUpc(suggested?.upc ?? null) !== null) ||
    (link.isrc !== null &&
      byIsrc.length === 0 &&
      (suggested?.isrcs.length ?? 0) > 0);
  if (suggested && !codeDisagrees) {
    return decide('exact_title', suggested, match.candidateRecordingIds);
  }
  return decide(
    match.kind === 'none' && byIsrc.length === 0 ? 'none' : 'ambiguous',
    undefined,
    match.kind === 'none'
      ? byIsrc.map(release => release.id)
      : match.candidateRecordingIds
  );
}
