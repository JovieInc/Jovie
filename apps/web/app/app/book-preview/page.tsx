import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BookLandingPage } from '@/components/features/book/BookLandingPage';
import { getCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { discoverBooksByAuthor } from '@/lib/book-discovery/discover';
import { toBookLandingData } from '@/lib/book-discovery/landing';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

export const metadata: Metadata = {
  title: 'Book preview | Jovie',
  robots: NOINDEX_ROBOTS,
};

const DISCOVERY_TIMEOUT_MS = 8000;

/**
 * Founder-only preview of the book smart link page an author would get.
 * Discovery runs live from the name in `?author=`, so nothing is stored or
 * published; anyone who is not an admin gets a 404.
 */
export default async function BookPreviewPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ author?: string | string[] }>;
}) {
  const access = await getCurrentAdminPageAccess();
  if (!access.isAuthenticated || !access.userId || !access.hasAdminRole) {
    notFound();
  }

  const { author } = await searchParams;
  const name = (Array.isArray(author) ? author[0] : author)?.trim();
  if (!name) notFound();

  const result = await discoverBooksByAuthor(name, {
    signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
  });
  if (result.status === 'upstream_failure') {
    throw new Error('Book discovery could not reach any catalog');
  }

  const book = result.status === 'found' ? result.books[0] : undefined;
  if (!book) notFound();

  const data = toBookLandingData(book, { handle: null });
  return (
    <BookLandingPage
      book={data.book}
      author={data.author}
      stores={data.stores}
    />
  );
}
