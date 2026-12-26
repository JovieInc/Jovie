import type { Meta, StoryObj } from '@storybook/nextjs-vite';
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
