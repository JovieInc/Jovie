import type { Metadata } from 'next';
import { BookLandingPage } from '@/components/features/book/BookLandingPage';
import { DEMO_BOOK_LANDING } from '@/components/features/book/demo-book';

export const metadata: Metadata = {
  title: 'Book smart link demo | Jovie',
};

/** The book smart link page on a fictional book, for visual capture. */
export default function DemoBookLandingPage() {
  return <BookLandingPage {...DEMO_BOOK_LANDING} />;
}
