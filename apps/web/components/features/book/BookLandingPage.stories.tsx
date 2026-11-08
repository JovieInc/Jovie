import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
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
  args: DEMO_BOOK_LANDING,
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
