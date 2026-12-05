/**
 * Book discovery contracts: a creator's name in, the books they wrote out,
 * each with the store links a book smart link page needs.
 *
 * Music discovery keys on ISRC/UPC (`lib/music-resolver`); books key on
 * ISBN-13. Sources are injectable so tests and certification runs replay
 * recorded responses instead of calling the network.
 */

export const BOOK_STORE_KEYS = [
  'amazon',
  'kindle',
  'audible',
  'apple_books',
  'bookshop',
  'barnes_noble',
  'google_play_books',
  'goodreads',
] as const;
export type BookStoreKey = (typeof BOOK_STORE_KEYS)[number];

/**
 * How a store link was built:
 * - `exact`: the store's own catalog returned this product URL.
 * - `isbn`: built from the ISBN on a route the store resolves to the product.
 * - `search`: a store search for title and author; lands one tap away.
 */
export type BookStoreLinkMatch = 'exact' | 'isbn' | 'search';

export interface BookStoreLink {
  readonly store: BookStoreKey;
  readonly url: string;
  readonly match: BookStoreLinkMatch;
}

export type BookFormat = 'print' | 'ebook' | 'audiobook';

export type BookSourceId = 'google_books' | 'open_library' | 'apple_books';

/** One book as a single source reported it, already normalized. */
export interface BookCandidate {
  readonly source: BookSourceId;
  readonly sourceId: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly authors: readonly string[];
  readonly publisher: string | null;
  /** ISO date or year as the source gave it. */
  readonly publishedDate: string | null;
  readonly description: string | null;
  readonly isbn13s: readonly string[];
  readonly coverUrl: string | null;
  readonly format: BookFormat | null;
  /** Product page on the source's own store, when it sells the book. */
  readonly storeUrl: string | null;
}

export type AuthorMatch = 'exact' | 'middle_name';

export type BookDiscoveryConfidence = 'high' | 'medium' | 'low';

/** A book merged across sources. */
export interface DiscoveredBook {
  /** Stable id: `isbn:<isbn13>` or `title:<normalized title>`. */
  readonly id: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly authors: readonly string[];
  readonly authorMatch: AuthorMatch;
  readonly publisher: string | null;
  readonly publishedDate: string | null;
  readonly description: string | null;
  readonly isbn13s: readonly string[];
  /** Print ISBN-13 when one is known; drives ISBN-built store links. */
  readonly primaryIsbn13: string | null;
  readonly coverUrl: string | null;
  readonly formats: readonly BookFormat[];
  readonly sources: readonly BookSourceId[];
  readonly storeLinks: readonly BookStoreLink[];
  readonly confidence: BookDiscoveryConfidence;
  /** Identity hints (employer, field) found in the book's own metadata. */
  readonly matchedHints: readonly string[];
}

export interface BookSourceQuery {
  readonly author: string;
  readonly signal?: AbortSignal;
}

export interface BookSources {
  readonly googleBooks: (query: BookSourceQuery) => Promise<BookSourceResult>;
  readonly openLibrary: (query: BookSourceQuery) => Promise<BookSourceResult>;
  readonly appleBooks: (query: BookSourceQuery) => Promise<BookSourceResult>;
}

export type BookSourceResult =
  | { readonly ok: true; readonly candidates: readonly BookCandidate[] }
  | { readonly ok: false; readonly reason: 'unavailable' | 'rate_limited' };

export type BookDiscoveryResult =
  | {
      readonly status: 'found';
      readonly author: string;
      readonly books: readonly DiscoveredBook[];
      readonly unavailableSources: readonly BookSourceId[];
    }
  | {
      readonly status: 'not_found';
      readonly author: string;
      readonly unavailableSources: readonly BookSourceId[];
    }
  | {
      /** Every source failed; absence of books is not evidence of none. */
      readonly status: 'upstream_failure';
      readonly author: string;
      readonly unavailableSources: readonly BookSourceId[];
    };
