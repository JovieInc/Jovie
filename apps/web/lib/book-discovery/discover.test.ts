import { describe, expect, it, vi } from 'vitest';
import {
  APPLE_AUDIOBOOKS_MARA_ELLISON,
  APPLE_EBOOKS_MARA_ELLISON,
  GOOGLE_BOOKS_MARA_ELLISON,
  OPEN_LIBRARY_MARA_ELLISON,
} from './__fixtures__/quiet-advantage';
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
        candidates: parseGoogleBooksVolumes(GOOGLE_BOOKS_MARA_ELLISON),
      }),
    openLibrary: async () =>
      ok({
        ok: true,
        candidates: parseOpenLibrarySearch(OPEN_LIBRARY_MARA_ELLISON),
      }),
    appleBooks: async () =>
      ok({
        ok: true,
        candidates: [
          ...parseAppleBooksSearch(APPLE_EBOOKS_MARA_ELLISON),
          ...parseAppleBooksSearch(APPLE_AUDIOBOOKS_MARA_ELLISON),
        ],
      }),
    ...overrides,
  };
}

describe('discoverBooksByAuthor', () => {
  it("finds Mara Ellison's book from their name alone and merges every edition", async () => {
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: fixtureSources(),
    });

    expect(result.status).toBe('found');
    if (result.status !== 'found') return;
    expect(result.books).toHaveLength(1);
    const [book] = result.books;
    expect(book).toMatchObject({
      id: 'isbn:9781999990015',
      title: 'The Quiet Advantage',
      subtitle: 'Small Habits that Compound at Work',
      authors: ['Mara J. Ellison'],
      authorMatch: 'exact',
      publisher: 'Northlight Press',
      primaryIsbn13: '9781999990015',
      formats: ['print', 'ebook', 'audiobook'],
      sources: ['google_books', 'open_library', 'apple_books'],
      confidence: 'high',
    });
    expect(book.isbn13s).toEqual(
      expect.arrayContaining(['9781999990015', '9781999990022'])
    );
    expect(book.coverUrl).toContain('1200x1200bb');
  });

  it('builds store links in page order, exact links where a catalog had them', async () => {
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: fixtureSources(),
    });
    if (result.status !== 'found') throw new Error(result.status);
    expect(result.books[0].storeLinks).toEqual([
      {
        store: 'amazon',
        url: 'https://www.amazon.com/dp/1999990013',
        match: 'isbn',
      },
      {
        store: 'kindle',
        url: 'https://www.amazon.com/s?k=The%20Quiet%20Advantage%20Mara%20J.%20Ellison&i=digital-text',
        match: 'search',
      },
      {
        store: 'audible',
        url: 'https://www.audible.com/search?keywords=The%20Quiet%20Advantage%20Mara%20J.%20Ellison',
        match: 'search',
      },
      {
        store: 'apple_books',
        url: 'https://books.apple.com/us/book/the-quiet-advantage/id6700000001?uo=4',
        match: 'exact',
      },
      {
        store: 'bookshop',
        url: 'https://bookshop.org/book/9781999990015',
        match: 'isbn',
      },
      {
        store: 'barnes_noble',
        url: 'https://www.barnesandnoble.com/s/9781999990015',
        match: 'isbn',
      },
      {
        store: 'google_play_books',
        url: 'https://play.google.com/store/books/details?id=gb-quiet-advantage-ebook',
        match: 'exact',
      },
      {
        store: 'goodreads',
        url: 'https://www.goodreads.com/book/isbn/9781999990015',
        match: 'isbn',
      },
    ]);
  });

  it('keeps the leading "The" when one catalog drops it', async () => {
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: fixtureSources({
        googleBooks: async () =>
          ok({
            ok: true,
            candidates: parseGoogleBooksVolumes(GOOGLE_BOOKS_MARA_ELLISON).map(
              candidate =>
                candidate.title === 'The Quiet Advantage'
                  ? { ...candidate, title: 'Quiet Advantage' }
                  : candidate
            ),
          }),
      }),
    });
    if (result.status !== 'found') throw new Error(result.status);
    expect(result.books.map(b => b.title)).toEqual(['The Quiet Advantage']);
  });

  it('drops namesakes and records identity hints found in the metadata', async () => {
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: fixtureSources(),
      identityHints: ['radio', 'Acme'],
    });
    if (result.status !== 'found') throw new Error(result.status);
    expect(result.books.map(b => b.title)).toEqual(['The Quiet Advantage']);
    expect(result.books[0].matchedHints).toEqual(['radio']);
  });

  it('still finds the book when a source is down, and says which', async () => {
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: fixtureSources({
        googleBooks: async () => ({ ok: false, reason: 'rate_limited' }),
      }),
    });
    expect(result.status).toBe('found');
    if (result.status !== 'found') return;
    expect(result.unavailableSources).toEqual(['google_books']);
    expect(result.books[0].primaryIsbn13).toBe('9781999990015');
    expect(result.books[0].storeLinks.map(l => l.store)).not.toContain(
      'google_play_books'
    );
  });

  it('reports an upstream failure, not "no books", when every source fails', async () => {
    const down = async (): Promise<BookSourceResult> => ({
      ok: false,
      reason: 'unavailable',
    });
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: { googleBooks: down, openLibrary: down, appleBooks: down },
    });
    expect(result.status).toBe('upstream_failure');
  });

  it('returns not_found when only namesakes come back', async () => {
    const empty = async (): Promise<BookSourceResult> => ({
      ok: true,
      candidates: [],
    });
    const result = await discoverBooksByAuthor('Mara Ellison', {
      sources: {
        googleBooks: async () => ({
          ok: true,
          candidates: parseGoogleBooksVolumes({
            items: [GOOGLE_BOOKS_MARA_ELLISON.items[2]],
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
    await discoverBooksByAuthor('  Mara Ellison ', {
      sources: fixtureSources({ googleBooks }),
    });
    expect(googleBooks).toHaveBeenCalledWith(
      expect.objectContaining({ author: 'Mara Ellison' })
    );
  });
});

describe('normalizeBookTitle', () => {
  it('merges editions that differ only in subtitle, case or article', () => {
    expect(normalizeBookTitle('The Quiet Advantage: Small Habits')).toBe(
      normalizeBookTitle('Quiet Advantage')
    );
  });
});

describe('source parsers', () => {
  it('upgrades Google thumbnails to https at full size', () => {
    const [book] = parseGoogleBooksVolumes(GOOGLE_BOOKS_MARA_ELLISON);
    expect(book.coverUrl).toMatch(/^https:\/\/books\.google\.com\/.*zoom=0/);
    expect(book.coverUrl).not.toContain('edge=curl');
    expect(book.description).toBe(
      'A practical playbook from a former radio producer to maximize luck in life and career.'
    );
  });

  it('splits Apple titles and drops the Unabridged tag', () => {
    const [audio] = parseAppleBooksSearch(APPLE_AUDIOBOOKS_MARA_ELLISON);
    expect(audio).toMatchObject({
      title: 'The Quiet Advantage',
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
