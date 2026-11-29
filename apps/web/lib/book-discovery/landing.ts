import type { BookStoreKey, DiscoveredBook } from './types';

/** Page props for a book smart link, built straight from discovery. */
export interface BookLandingData {
  readonly book: {
    readonly title: string;
    readonly subtitle: string | null;
    readonly coverUrl: string | null;
    readonly publisher: string | null;
    readonly publishedYear: string | null;
    readonly formats: DiscoveredBook['formats'];
  };
  readonly author: { readonly name: string; readonly handle: string | null };
  readonly stores: readonly {
    readonly key: BookStoreKey;
    readonly url: string;
  }[];
}

/** Drops the corporate suffix so the meta line reads "Wiley", not "John Wiley & Sons". */
export function shortPublisherName(publisher: string | null): string | null {
  if (!publisher) return null;
  if (/\bwiley\b/i.test(publisher)) return 'Wiley';
  return (
    publisher
      .replace(
        /,?\s+(?:inc\.?|llc|ltd\.?|limited|publishers?|publishing(?: group)?)$/i,
        ''
      )
      .trim() || publisher
  );
}

export function toBookLandingData(
  book: DiscoveredBook,
  author: { readonly name?: string; readonly handle: string | null }
): BookLandingData {
  return {
    book: {
      title: book.title,
      subtitle: book.subtitle,
      coverUrl: book.coverUrl,
      publisher: shortPublisherName(book.publisher),
      publishedYear: book.publishedDate?.slice(0, 4) ?? null,
      formats: book.formats,
    },
    author: {
      name: author.name ?? book.authors[0] ?? '',
      handle: author.handle,
    },
    stores: book.storeLinks.map(link => ({ key: link.store, url: link.url })),
  };
}
