import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { screen, userEvent } from 'storybook/test';
import { BookingPressRow } from './BookingPressRow';
import { inquiryArtist } from './booking-press-fixture';

const meta: Meta<typeof BookingPressRow> = {
  title: 'Profile/BookingPressRow',
  component: BookingPressRow,
  args: { artist: inquiryArtist, desktop: false, afterShelf: false },
  decorators: [
    Story => (
      <div className='mx-auto max-w-sm bg-black p-5'>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof BookingPressRow>;
export const Both: Story = { args: { afterShelf: true } };
export const BookingOnly: Story = {
  args: {
    artist: {
      ...inquiryArtist,
      inquiryRecipients: inquiryArtist.inquiryRecipients?.slice(0, 1),
    },
  },
};
export const PressOnly: Story = {
  args: {
    desktop: true,
    artist: {
      ...inquiryArtist,
      inquiryRecipients: inquiryArtist.inquiryRecipients?.slice(1),
    },
  },
};

export const Empty: Story = {
  args: { artist: { ...inquiryArtist, inquiryRecipients: [] } },
};
export const Partial: Story = {
  args: {
    artist: {
      ...inquiryArtist,
      inquiryRecipients: [{ category: 'booking', territories: [] }],
    },
  },
};
export const LongContent: Story = {
  args: {
    artist: {
      ...inquiryArtist,
      inquiryRecipients: [
        {
          category: 'press',
          territories: [],
          name: 'Sola Venn of Harbour Lights International Publicity',
        },
      ],
    },
  },
  play: openSheet,
};
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
async function openSheet({ canvasElement }: { canvasElement: HTMLElement }) {
  canvasElement.querySelector('button')?.click();
  await screen.findByRole('dialog');
}
export const ErrorValidation: Story = {
  play: async context => {
    await openSheet(context);
    await userEvent.click(screen.getByText('Send to Booking'));
  },
};
export const PermissionDenied: Story = {
  args: { artist: { ...inquiryArtist, inquiryRecipients: undefined } },
};
export const Offline: Story = {
  ...PressOnly,
  play: async context => {
    await openSheet(context);
    await userEvent.type(screen.getByLabelText('Your outlet'), 'North Sound');
    await userEvent.type(
      screen.getByLabelText('Your email'),
      'nora@example.com'
    );
    await userEvent.type(screen.getByLabelText('What you need'), 'Interview');
    const original = window.fetch;
    try {
      window.fetch = async () => {
        throw new TypeError('Offline');
      };
      await userEvent.click(screen.getByText('Send to Press'));
      await screen.findByRole('alert');
    } finally {
      window.fetch = original;
    }
  },
};
