import { describe, expect, it, vi } from 'vitest';
import {
  APPLE_AUDIOBOOKS_DANIEL_KANG,
  APPLE_EBOOKS_DANIEL_KANG,
  GOOGLE_BOOKS_DANIEL_KANG,
  OPEN_LIBRARY_DANIEL_KANG,
} from './__fixtures__/super-upside-factor';
import { discoverBooksByAuthor, normalizeBookTitle } from './discover';
import {
  parseAppleBooksSearch,
  parseGoogleBooksVolumes,
  parseOpenLibrarySearch,
} from './sources';
import type { BookSourceResult, BookSources } from './types';

const ok = (candidates: BookSourceResult & { ok: true }) => candidates;

function fixtureSources(overrides: Partial<BookSources> = {}): BookSources {
  return {
    googleBooks: async () =>
      ok({
        ok: true,
        candidates: parseGoogleBooksVolumes(GOOGLE_BOOKS_DANIEL_KANG),
      }),
    openLibrary: async () =>
      ok({
        ok: true,
        candidates: parseOpenLibrarySearch(OPEN_LIBRARY_DANIEL_KANG),
      }),
    appleBooks: async () =>
      ok({
        ok: true,
        candidates: [
          ...parseAppleBooksSearch(APPLE_EBOOKS_DANIEL_KANG),
          ...parseAppleBooksSearch(APPLE_AUDIOBOOKS_DANIEL_KANG),
        ],
      }),
    ...overrides,
  };
}

describe('discoverBooksByAuthor', () => {
  it("finds Daniel Kang's book from his name alone and merges every edition", async () => {
    const result = await discoverBooksByAuthor('Daniel Kang', {
      sources: fixtureSources(),
    });

    expect(result.status).toBe('found');
    if (result.status !== 'found') return;
    expect(result.books).toHaveLength(1);
    const [book] = result.books;
    expect(book).toMatchObject({
      id: 'isbn:9781394254910',
      title: 'The Super Upside Factor',
      subtitle: 'Asymmetric Principles that Will 10X Your Life',
      authors: ['Daniel S. Kang'],
      authorMatch: 'exact',
      publisher: 'John Wiley & Sons',
      primaryIsbn13: '9781394254910',
      formats: ['print', 'ebook', 'audiobook'],
      sources: ['google_books', 'open_library', 'apple_books'],
      confidence: 'high',
    });
    expect(book.isbn13s).toEqual(
      expect.arrayContaining(['9781394254910', '9781394254927'])
    );
    expect(book.coverUrl).toContain('1200x1200bb');
  });

  it('builds store links in page order, exact links where a catalog had them', async () => {
    const result = await discoverBooksByAuthor('Daniel Kang', {
      sources: fixtureSources(),
    });
    if (result.status !== 'found') throw new Error(result.status);
    expect(result.books[0].storeLinks).toEqual([
      {
        store: 'amazon',
        url: 'https://www.amazon.com/dp/1394254911',
        match: 'isbn',
      },
      {
        store: 'kindle',
        url: 'https://www.amazon.com/s?k=The%20Super%20Upside%20Factor%20Daniel%20S.%20Kang&i=digital-text',
        match: 'search',
      },
      {
        store: 'audible',
        url: 'https://www.audible.com/search?keywords=The%20Super%20Upside%20Factor%20Daniel%20S.%20Kang',
        match: 'search',
      },
      {
        store: 'apple_books',
        url: 'https://books.apple.com/us/book/the-super-upside-factor/id6700000001?uo=4',
        match: 'exact',
      },
      {
        store: 'bookshop',
        url: 'https://bookshop.org/book/9781394254910',
        match: 'isbn',
      },
      {
        store: 'barnes_noble',
        url: 'https://www.barnesandnoble.com/s/9781394254910',
        match: 'isbn',
      },
      {
        store: 'google_play_books',
        url: 'https://play.google.com/store/books/details?id=gb-super-upside-ebook',
        match: 'exact',
      },
      {
        store: 'goodreads',
        url: 'https://www.goodreads.com/book/isbn/9781394254910',
        match: 'isbn',
      },
    ]);
  });

  it('drops namesakes and records identity hints found in the metadata', async () => {
    const result = await discoverBooksByAuthor('Daniel Kang', {
      sources: fixtureSources(),
      identityHints: ['venture', 'Expedia'],
    });
    if (result.status !== 'found') throw new Error(result.status);
    expect(result.books.map(b => b.title)).toEqual(['The Super Upside Factor']);
    expect(result.books[0].matchedHints).toEqual(['venture']);
  });

  it('still finds the book when a source is down, and says which', async () => {
    const result = await discoverBooksByAuthor('Daniel Kang', {
      sources: fixtureSources({
        googleBooks: async () => ({ ok: false, reason: 'rate_limited' }),
      }),
    });
    expect(result.status).toBe('found');
    if (result.status !== 'found') return;
    expect(result.unavailableSources).toEqual(['google_books']);
    expect(result.books[0].primaryIsbn13).toBe('9781394254910');
    expect(result.books[0].storeLinks.map(l => l.store)).not.toContain(
      'google_play_books'
    );
  });

  it('reports an upstream failure, not "no books", when every source fails', async () => {
    const down = async (): Promise<BookSourceResult> => ({
      ok: false,
      reason: 'unavailable',
    });
    const result = await discoverBooksByAuthor('Daniel Kang', {
      sources: { googleBooks: down, openLibrary: down, appleBooks: down },
    });
    expect(result.status).toBe('upstream_failure');
  });

  it('returns not_found when only namesakes come back', async () => {
    const empty = async (): Promise<BookSourceResult> => ({
      ok: true,
      candidates: [],
    });
    const result = await discoverBooksByAuthor('Daniel Kang', {
      sources: {
        googleBooks: async () => ({
          ok: true,
          candidates: parseGoogleBooksVolumes({
            items: [GOOGLE_BOOKS_DANIEL_KANG.items[2]],
          }),
        }),
        openLibrary: empty,
        appleBooks: empty,
      },
    });
    expect(result.status).toBe('not_found');
  });

  it('passes the trimmed name to every source', async () => {
    const googleBooks = vi.fn(async () => ({
      ok: true as const,
      candidates: [],
    }));
    await discoverBooksByAuthor('  Daniel Kang ', {
      sources: fixtureSources({ googleBooks }),
    });
    expect(googleBooks).toHaveBeenCalledWith(
      expect.objectContaining({ author: 'Daniel Kang' })
    );
  });
});

describe('normalizeBookTitle', () => {
  it('merges editions that differ only in subtitle, case or article', () => {
    expect(
      normalizeBookTitle('The Super Upside Factor: Asymmetric Principles')
    ).toBe(normalizeBookTitle('Super Upside Factor'));
  });
});

describe('source parsers', () => {
  it('upgrades Google thumbnails to https at full size', () => {
    const [book] = parseGoogleBooksVolumes(GOOGLE_BOOKS_DANIEL_KANG);
    expect(book.coverUrl).toMatch(/^https:\/\/books\.google\.com\/.*zoom=0/);
    expect(book.coverUrl).not.toContain('edge=curl');
    expect(book.description).toBe(
      'A practical playbook from a former venture capitalist to maximize luck in life and career.'
    );
  });

  it('splits Apple titles and drops the Unabridged tag', () => {
    const [audio] = parseAppleBooksSearch(APPLE_AUDIOBOOKS_DANIEL_KANG);
    expect(audio).toMatchObject({
      title: 'The Super Upside Factor',
      format: 'audiobook',
    });
  });

  it('ignores rows that are not books', () => {
    expect(
      parseAppleBooksSearch({ results: [{ kind: 'song', trackName: 'x' }] })
    ).toEqual([]);
    expect(parseGoogleBooksVolumes({ items: [{ id: 'x' }] })).toEqual([]);
    expect(parseOpenLibrarySearch(null)).toEqual([]);
  });
});
