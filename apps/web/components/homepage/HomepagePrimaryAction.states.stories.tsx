import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  HomepagePrimaryAction,
  HomepagePrimaryActionLoading,
} from './HomepagePrimaryAction';

const meta = {
  title: 'Marketing/HomepagePrimaryAction States',
  component: HomepagePrimaryAction,
  parameters: { layout: 'centered' },
  args: {
    appearance: 'editorial',
    placeholder: 'Search your name',
    submitLabel: 'Find me',
    submitTestId: 'homepage-primary-cta',
  },
} satisfies Meta<typeof HomepagePrimaryAction>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: static shell reserved until the client search chunk hydrates. */
export const LoadingHydrationDefer: Story = {
  render: () => <HomepagePrimaryActionLoading />,
};

/** Loading: artist lookup stays in flight while the visitor types. */
export const LoadingSearching: Story = {
  play: async ({ canvasElement }) => {
    const original = globalThis.fetch;
    globalThis.fetch = () => new Promise<Response>(() => {});
    try {
      const canvas = within(canvasElement);
      await userEvent.type(await canvas.findByRole('combobox'), 'Alex Example');
      await expect(
        canvas.getByRole('button', { name: 'Find me' })
      ).toBeVisible();
    } finally {
      globalThis.fetch = original;
    }
  },
};

/** Long content: a placeholder and action label past the pill's width. */
export const LongContentPlaceholder: Story = {
  args: {
    placeholder: 'Search your artist name, band name or paste a Spotify link',
    submitLabel: 'Find my profile',
  },
  decorators: [
    Story => (
      <div className='w-80 max-w-full'>
        <Story />
      </div>
    ),
  ],
};

/** Right-to-left: Arabic placeholder and action in an Arabic document. */
export const RtlArabic: Story = {
  args: { placeholder: 'ابحث عن اسمك', submitLabel: 'ابحث' },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='w-96 max-w-full'>
        <Story />
      </div>
    ),
  ],
};
