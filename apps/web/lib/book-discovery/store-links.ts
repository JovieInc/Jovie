import { toIsbn10 } from './isbn';
import type { BookFormat, BookStoreKey, BookStoreLink } from './types';

/** Store order on a book smart link page: biggest store first. */
export const BOOK_STORE_ORDER: readonly BookStoreKey[] = [
  'amazon',
  'kindle',
  'audible',
  'apple_books',
  'bookshop',
  'barnes_noble',
  'google_play_books',
  'goodreads',
];

export interface StoreLinkInput {
  readonly title: string;
  readonly author: string;
  readonly primaryIsbn13: string | null;
  readonly formats: readonly BookFormat[];
  readonly appleBooksUrl: string | null;
  readonly googlePlayUrl: string | null;
}

function searchTerms(title: string, author: string): string {
  return encodeURIComponent(`${title} ${author}`);
}

/**
 * Store links for one book. Exact catalog URLs win; ISBN routes come next;
 * title searches cover stores with no public lookup (Kindle, Audible). A
 * store with no way to reach the book is left out, never guessed.
 */
export function buildBookStoreLinks(input: StoreLinkInput): BookStoreLink[] {
  const links = new Map<BookStoreKey, BookStoreLink>();
  const terms = searchTerms(input.title, input.author);
  const isbn = input.primaryIsbn13;
  const isbn10 = isbn ? toIsbn10(isbn) : null;

  if (isbn10) {
    links.set('amazon', {
      store: 'amazon',
      url: `https://www.amazon.com/dp/${isbn10}`,
      match: 'isbn',
    });
  } else if (isbn) {
    links.set('amazon', {
      store: 'amazon',
      url: `https://www.amazon.com/s?k=${isbn}&i=stripbooks`,
      match: 'search',
    });
  }
  links.set('kindle', {
    store: 'kindle',
    url: `https://www.amazon.com/s?k=${terms}&i=digital-text`,
    match: 'search',
  });
  if (input.formats.includes('audiobook')) {
    links.set('audible', {
      store: 'audible',
      url: `https://www.audible.com/search?keywords=${terms}`,
      match: 'search',
    });
  }
  if (input.appleBooksUrl) {
    links.set('apple_books', {
      store: 'apple_books',
      url: input.appleBooksUrl,
      match: 'exact',
    });
  }
  if (isbn) {
    links.set('bookshop', {
      store: 'bookshop',
      url: `https://bookshop.org/book/${isbn}`,
      match: 'isbn',
    });
    links.set('barnes_noble', {
      store: 'barnes_noble',
      url: `https://www.barnesandnoble.com/s/${isbn}`,
      match: 'isbn',
    });
  }
  if (input.googlePlayUrl) {
    links.set('google_play_books', {
      store: 'google_play_books',
      url: input.googlePlayUrl,
      match: 'exact',
    });
  }
  if (isbn) {
    links.set('goodreads', {
      store: 'goodreads',
      url: `https://www.goodreads.com/book/isbn/${isbn}`,
      match: 'isbn',
    });
  }

  return BOOK_STORE_ORDER.flatMap(store => {
    const link = links.get(store);
    return link ? [link] : [];
  });
}
