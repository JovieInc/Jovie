import { beforeEach, describe, expect, it, vi } from 'vitest';

const { accessMock, discoverMock, notFoundMock } = vi.hoisted(() => ({
  accessMock: vi.fn(),
  discoverMock: vi.fn(),
  notFoundMock: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound: notFoundMock }));
vi.mock('@/lib/admin/page-access', () => ({
  getCurrentAdminPageAccess: accessMock,
}));
vi.mock('@/lib/book-discovery/discover', () => ({
  discoverBooksByAuthor: discoverMock,
}));
vi.mock('@/components/features/book/BookLandingPage', () => ({
  BookLandingPage: () => null,
}));

import BookPreviewPage from './page';

const ADMIN = {
  isAuthenticated: true,
  userId: 'user_admin',
  hasAdminRole: true,
};

const BOOK = {
  id: 'isbn:9781999990015',
  title: 'The Quiet Advantage',
  subtitle: 'Small Habits that Compound at Work',
  authors: ['Mara J. Ellison'],
  publisher: 'Northlight Press',
  publishedDate: '2025-03-25',
  coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
  formats: ['print', 'ebook'],
  storeLinks: [
    { store: 'bookshop', url: 'https://bookshop.org/book/9781999990015' },
  ],
};

function params(author?: string) {
  return { searchParams: Promise.resolve(author ? { author } : {}) };
}

describe('BookPreviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is a 404 for anyone who is not an admin, before any discovery', async () => {
    accessMock.mockResolvedValue({
      isAuthenticated: true,
      userId: 'u',
      hasAdminRole: false,
    });
    await expect(BookPreviewPage(params('Mara Ellison'))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(discoverMock).not.toHaveBeenCalled();
  });

  it('is a 404 with no author name', async () => {
    accessMock.mockResolvedValue(ADMIN);
    await expect(BookPreviewPage(params('  '))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(discoverMock).not.toHaveBeenCalled();
  });

  it('renders the first discovered book for the author', async () => {
    accessMock.mockResolvedValue(ADMIN);
    discoverMock.mockResolvedValue({
      status: 'found',
      author: 'Mara Ellison',
      books: [BOOK],
      unavailableSources: [],
    });
    const element = await BookPreviewPage(params(' Mara Ellison '));
    expect(discoverMock).toHaveBeenCalledWith(
      'Mara Ellison',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(element.props).toMatchObject({
      book: { title: 'The Quiet Advantage', publishedYear: '2025' },
      author: { name: 'Mara J. Ellison', handle: null },
      stores: [
        { key: 'bookshop', url: 'https://bookshop.org/book/9781999990015' },
      ],
    });
  });

  it('is a 404 when the author has no books', async () => {
    accessMock.mockResolvedValue(ADMIN);
    discoverMock.mockResolvedValue({
      status: 'not_found',
      author: 'x',
      unavailableSources: [],
    });
    await expect(BookPreviewPage(params('Nobody'))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
  });

  it('fails loudly when every catalog is down, instead of claiming no books', async () => {
    accessMock.mockResolvedValue(ADMIN);
    discoverMock.mockResolvedValue({
      status: 'upstream_failure',
      author: 'x',
      unavailableSources: ['google_books', 'open_library', 'apple_books'],
    });
    await expect(BookPreviewPage(params('Mara Ellison'))).rejects.toThrow(
      'Book discovery could not reach any catalog'
    );
  });
});
