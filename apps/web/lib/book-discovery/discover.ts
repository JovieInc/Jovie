import { bestAuthorMatch } from './author-match';
import { createDefaultBookSources } from './sources';
import { buildBookStoreLinks } from './store-links';
import type {
  AuthorMatch,
  BookCandidate,
  BookDiscoveryConfidence,
  BookDiscoveryResult,
  BookFormat,
  BookSourceId,
  BookSources,
  DiscoveredBook,
} from './types';

export interface DiscoverBooksOptions {
  readonly sources?: BookSources;
  /**
   * Words that tie a book to this creator rather than a namesake, such as
   * an employer or field ("Acme", "radio"). Matches raise confidence;
   * misses never drop a book.
   */
  readonly identityHints?: readonly string[];
  readonly signal?: AbortSignal;
}

/** Title used to merge editions: no subtitle, case, punctuation or "the". */
export function normalizeBookTitle(title: string): string {
  return title
    .split(/[:(]/)[0]
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^(the|a|an) /, '')
    .replace(/\s+/g, '')
    .trim();
}

interface MatchedCandidate {
  readonly candidate: BookCandidate;
  readonly authorMatch: AuthorMatch;
}

interface Group {
  readonly titleKey: string;
  readonly isbns: Set<string>;
  readonly members: MatchedCandidate[];
}

/**
 * Groups editions of one book: same ISBN-13, or same normalized title from
 * the same credited author. Apple carries no ISBNs, so it joins by title.
 */
function groupCandidates(matched: readonly MatchedCandidate[]): Group[] {
  const groups: Group[] = [];
  for (const entry of matched) {
    const titleKey = normalizeBookTitle(entry.candidate.title);
    if (!titleKey) continue;
    const group = groups.find(
      g =>
        g.titleKey === titleKey ||
        entry.candidate.isbn13s.some(isbn => g.isbns.has(isbn))
    );
    if (group) {
      group.members.push(entry);
      for (const isbn of entry.candidate.isbn13s) group.isbns.add(isbn);
    } else {
      groups.push({
        titleKey,
        isbns: new Set(entry.candidate.isbn13s),
        members: [entry],
      });
    }
  }
  return groups;
}

const SOURCE_PRIORITY: readonly BookSourceId[] = [
  'google_books',
  'open_library',
  'apple_books',
];

/**
 * Editions merge without the leading article, so one catalog may say
 * "Super Upside Factor" where another says "The Super Upside Factor". Show
 * the fuller form, as the cover prints it, when any source has it.
 */
function displayTitle(members: readonly MatchedCandidate[]): string {
  const titles = SOURCE_PRIORITY.flatMap(source =>
    members
      .filter(m => m.candidate.source === source)
      .map(m => m.candidate.title.trim())
      .filter(Boolean)
  );
  return (
    titles.find(title => /^(?:the|a|an)\s/iu.test(title)) ?? titles[0] ?? ''
  );
}

function first<T>(
  members: readonly MatchedCandidate[],
  pick: (candidate: BookCandidate) => T | null
): T | null {
  for (const source of SOURCE_PRIORITY) {
    for (const { candidate } of members) {
      if (candidate.source !== source) continue;
      const value = pick(candidate);
      if (value !== null && value !== undefined) return value;
    }
  }
  return null;
}

/** Print ISBN when a source says which edition is print; else the first. */
function primaryIsbn(members: readonly MatchedCandidate[]): string | null {
  const ebookIsbns = new Set(
    members
      .filter(m => m.candidate.format === 'ebook')
      .flatMap(m => m.candidate.isbn13s)
  );
  const print = members
    .filter(m => m.candidate.format === 'print')
    .flatMap(m => m.candidate.isbn13s)
    .find(isbn => !ebookIsbns.has(isbn));
  if (print) return print;
  const any = members.flatMap(m => m.candidate.isbn13s);
  return any.find(isbn => !ebookIsbns.has(isbn)) ?? any[0] ?? null;
}

function matchedHints(
  members: readonly MatchedCandidate[],
  hints: readonly string[]
): string[] {
  const haystack = members
    .map(({ candidate }) =>
      [
        candidate.title,
        candidate.subtitle,
        candidate.description,
        candidate.publisher,
      ]
        .filter(Boolean)
        .join(' ')
    )
    .join(' ')
    .toLowerCase();
  return hints.filter(
    hint => hint.trim() && haystack.includes(hint.toLowerCase())
  );
}

function confidenceFor(
  sources: readonly BookSourceId[],
  authorMatch: AuthorMatch,
  hints: readonly string[]
): BookDiscoveryConfidence {
  if (authorMatch === 'exact' && (sources.length >= 2 || hints.length > 0)) {
    return 'high';
  }
  if (sources.length >= 2 || hints.length > 0) return 'medium';
  return 'low';
}

function toDiscoveredBook(
  group: Group,
  author: string,
  hints: readonly string[]
): DiscoveredBook {
  const { members } = group;
  const sources = SOURCE_PRIORITY.filter(source =>
    members.some(m => m.candidate.source === source)
  );
  const authorMatch: AuthorMatch = members.some(m => m.authorMatch === 'exact')
    ? 'exact'
    : 'middle_name';
  const formats = (['print', 'ebook', 'audiobook'] as const).filter(format =>
    members.some(m => m.candidate.format === format)
  ) as BookFormat[];
  const title = displayTitle(members);
  const isbn13s = [...group.isbns];
  const primaryIsbn13 = primaryIsbn(members);
  const found = matchedHints(members, hints);
  const authors =
    first(members, c => (c.authors.length ? c.authors : null)) ?? [];
  return {
    id: primaryIsbn13 ? `isbn:${primaryIsbn13}` : `title:${group.titleKey}`,
    title,
    subtitle: first(members, c => c.subtitle),
    authors,
    authorMatch,
    publisher: first(members, c => c.publisher),
    publishedDate: first(members, c => c.publishedDate),
    description: first(members, c => c.description),
    isbn13s,
    primaryIsbn13,
    // Apple artwork is the sharpest public cover; Google is the fallback.
    coverUrl:
      members.find(
        m => m.candidate.source === 'apple_books' && m.candidate.coverUrl
      )?.candidate.coverUrl ?? first(members, c => c.coverUrl),
    formats,
    sources,
    storeLinks: buildBookStoreLinks({
      title,
      author: authors[0] ?? author,
      primaryIsbn13,
      formats,
      appleBooksUrl:
        members.find(
          m =>
            m.candidate.source === 'apple_books' &&
            m.candidate.format === 'ebook'
        )?.candidate.storeUrl ??
        members.find(m => m.candidate.source === 'apple_books')?.candidate
          .storeUrl ??
        null,
      googlePlayUrl:
        members.find(
          m => m.candidate.source === 'google_books' && m.candidate.storeUrl
        )?.candidate.storeUrl ?? null,
    }),
    confidence: confidenceFor(sources, authorMatch, found),
    matchedHints: found,
  };
}

const CONFIDENCE_RANK: Record<BookDiscoveryConfidence, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/**
 * Finds the books a creator wrote from their name alone. Every public
 * source is asked; books credited to a different person (same surname,
 * different first name) are dropped, and editions merge into one book.
 */
export async function discoverBooksByAuthor(
  author: string,
  options: DiscoverBooksOptions = {}
): Promise<BookDiscoveryResult> {
  const name = author.trim();
  const sources = options.sources ?? createDefaultBookSources();
  const hints = options.identityHints ?? [];
  const query = { author: name, signal: options.signal };

  const results = await Promise.all([
    sources.googleBooks(query).then(r => ['google_books', r] as const),
    sources.openLibrary(query).then(r => ['open_library', r] as const),
    sources.appleBooks(query).then(r => ['apple_books', r] as const),
  ]);
  const unavailableSources = results
    .filter(([, result]) => !result.ok)
    .map(([source]) => source);
  if (unavailableSources.length === results.length) {
    return { status: 'upstream_failure', author: name, unavailableSources };
  }

  const matched = results.flatMap(([, result]) =>
    result.ok
      ? result.candidates.flatMap(candidate => {
          const authorMatch = bestAuthorMatch(name, candidate.authors);
          return authorMatch ? [{ candidate, authorMatch }] : [];
        })
      : []
  );
  const books = groupCandidates(matched)
    .map(group => toDiscoveredBook(group, name, hints))
    .sort(
      (a, b) =>
        CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence] ||
        b.sources.length - a.sources.length ||
        (b.publishedDate ?? '').localeCompare(a.publishedDate ?? '')
    );

  return books.length > 0
    ? { status: 'found', author: name, books, unavailableSources }
    : { status: 'not_found', author: name, unavailableSources };
}
