import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { PROFILE_PHONE_TRANSFER_MEDIA_QUERY } from '../contracts';
import { ProfilePhoneTransfer } from './ProfilePhoneTransfer';

const meta = {
  title: 'Profile/Views/ProfilePhoneTransfer',
  component: ProfilePhoneTransfer,
  args: { handle: 'unfazed' },
  decorators: [
    Story => (
      <div className='w-80 rounded-xl bg-surface-1 p-2'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfilePhoneTransfer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Collapsed: Story = {};

export const EmptyQr: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.queryByRole('img', {
        name: 'Scan To Open This Profile On Your Phone',
      })
    ).toBeNull();
  },
};

export const Expanded: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    if (
      !canvasElement.ownerDocument.defaultView?.matchMedia(
        PROFILE_PHONE_TRANSFER_MEDIA_QUERY
      ).matches
    ) {
      await expect(
        canvas.queryByRole('button', { name: 'Open On Phone' })
      ).toBeNull();
      return;
    }
    const phone = await canvas.findByRole('button', { name: 'Open On Phone' });
    await userEvent.click(phone);
    await expect(phone).toHaveAttribute('aria-expanded', 'true');
    await expect(
      await canvas.findByRole('img', {
        name: 'Scan To Open This Profile On Your Phone',
      })
    ).toBeVisible();
  },
};

export const LongContent: Story = {
  args: { handle: 'the-extraordinary-midnight-radio-orchestra' },
  play: Expanded.play,
};

export const RtlOverflow: Story = {
  args: { handle: 'فنان-طويل-الاسم' },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='w-44 max-w-full'>
        <Story />
      </div>
    ),
  ],
  play: Expanded.play,
};
