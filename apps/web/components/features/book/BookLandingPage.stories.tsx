import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { toBookLandingData } from '@/lib/book-discovery/landing';
import type { DiscoveredBook } from '@/lib/book-discovery/types';
import { BookLandingPage } from './BookLandingPage';
import { DEMO_BOOK_LANDING } from './demo-book';

const meta = {
  title: 'Public/Routes/BookSmartLink',
  component: BookLandingPage,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <DemoClientProviders>
        <Story />
      </DemoClientProviders>
    ),
  ],
  args: {
    book: {
      title: DEMO_BOOK_LANDING.book.title,
      subtitle: DEMO_BOOK_LANDING.book.subtitle,
      coverUrl: DEMO_BOOK_LANDING.book.coverUrl,
      publisher: 'Northlight',
      publishedYear: '2025',
      formats: ['print', 'ebook', 'audiobook'],
    },
    author: DEMO_BOOK_LANDING.author,
    stores: DEMO_BOOK_LANDING.stores,
  },
} satisfies Meta<typeof BookLandingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NoCover: Story = {
  args: { book: { ...DEMO_BOOK_LANDING.book, coverUrl: null } },
};

export const NoSubtitle: Story = {
  args: { book: { ...DEMO_BOOK_LANDING.book, subtitle: null } },
};

export const OneStore: Story = {
  args: { stores: DEMO_BOOK_LANDING.stores.slice(0, 1) },
};

export const NoStores: Story = {
  args: { stores: [] },
};

export const MenuOpen: Story = {
  args: { initialMenuOpen: true },
};

/** A fictional book as discovery returns it, for the founder preview story. */
const PREVIEW_BOOK: DiscoveredBook = {
  id: 'isbn:9781999990015',
  title: 'The Quiet Advantage',
  subtitle: 'Small Habits that Compound at Work',
  authors: ['Mara J. Ellison'],
  authorMatch: 'exact',
  publisher: 'Northlight Press',
  publishedDate: '2025-03-25',
  description: null,
  isbn13s: ['9781999990015'],
  primaryIsbn13: '9781999990015',
  coverUrl: '/images/demo/book-cover-1.png',
  formats: ['print', 'ebook'],
  sources: ['open_library'],
  storeLinks: DEMO_BOOK_LANDING.stores.map(store => ({
    store: store.key,
    url: store.url,
    match: 'search',
  })),
  confidence: 'high',
  matchedHints: [],
};

/**
 * What /app/book-preview draws: discovery's first book through
 * toBookLandingData, unpublished, with the catalog's author name and the
 * publisher's corporate suffix dropped.
 */
export const FounderPreview: Story = {
  args: toBookLandingData(PREVIEW_BOOK, { handle: null }),
};
