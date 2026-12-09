import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { BookLandingPage } from './BookLandingPage';
import { DEMO_BOOK_LANDING } from './demo-book';

/**
 * State coverage for the book smart link; the default look lives in
 * BookLandingPage.stories.tsx.
 */
const baseBook = {
  title: DEMO_BOOK_LANDING.book.title,
  subtitle: DEMO_BOOK_LANDING.book.subtitle,
  coverUrl: DEMO_BOOK_LANDING.book.coverUrl,
  publisher: 'Northlight',
  publishedYear: '2025',
  formats: ['print', 'ebook', 'audiobook'] as const,
};

const meta = {
  title: 'Public/Routes/BookSmartLink States',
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
    book: { ...baseBook, formats: ['print', 'ebook', 'audiobook'] },
    author: DEMO_BOOK_LANDING.author,
    stores: DEMO_BOOK_LANDING.stores,
  },
} satisfies Meta<typeof BookLandingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a book with no cover, subtitle or store link still holds its frame. */
export const EmptyBook: Story = {
  args: {
    book: {
      ...baseBook,
      subtitle: null,
      coverUrl: null,
      formats: ['print', 'ebook', 'audiobook'],
    },
    stores: [],
  },
  play: async () => {
    await expect(screen.getByText('No store links yet.')).toBeVisible();
  },
};

/** Partial: one format and one store leave the rest of the metadata absent. */
export const PartialMetadata: Story = {
  args: {
    book: {
      ...baseBook,
      subtitle: null,
      publisher: null,
      publishedYear: null,
      formats: ['print', 'ebook', 'audiobook'],
    },
    stores: DEMO_BOOK_LANDING.stores.slice(0, 1),
  },
  play: async () => {
    await expect(
      screen.getByRole('button', { name: 'Get the Book' })
    ).toBeVisible();
  },
};

/** Long content: a long title, subtitle and author wrap under the cover. */
export const LongContent: Story = {
  args: {
    book: {
      ...baseBook,
      title:
        'The Long Winter of Small Rooms: Letters, Drafts and Field Notes from a Studio That Never Quite Closed',
      subtitle:
        'A collected edition with commentary, an afterword and a complete index of every collaborating artist mentioned in the margins.',
      formats: ['print', 'ebook', 'audiobook'],
    },
    author: {
      name: 'Alexandra Kingston-Montgomery',
      handle: 'alexandra-kingston-montgomery',
    },
  },
  play: async () => {
    await expect(
      screen.getByText(/The Long Winter of Small Rooms/)
    ).toBeVisible();
  },
};

/** RTL overflow: Arabic book copy keeps the action dial at the start edge. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    book: {
      ...baseBook,
      title: 'شتاء الغرف الصغيرة',
      subtitle: 'رسائل ومسودات وملاحظات ميدانية من استوديو',
      formats: ['print', 'ebook', 'audiobook'],
    },
    author: { name: 'أليكساندرا كينغستون', handle: 'alexandra' },
  },
  play: async () => {
    await expect(screen.getByText('شتاء الغرف الصغيرة')).toBeVisible();
  },
};
