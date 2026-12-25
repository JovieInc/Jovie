import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Banner } from '@/components/feedback/Banner';
import {
  fanNotice,
  SubscriptionConfirmedBanner,
} from './SubscriptionConfirmedBanner';

const meta = {
  title: 'Features/Profile/SubscriptionConfirmedBanner',
  component: SubscriptionConfirmedBanner,
  parameters: {
    layout: 'centered',
    nextjs: {
      appDirectory: true,
    },
  },
  render: () => {
    globalThis.history.replaceState({}, '', '/tim?subscribed=confirmed');
    return (
      <div className='w-96'>
        <SubscriptionConfirmedBanner />
      </div>
    );
  },
} satisfies Meta<typeof SubscriptionConfirmedBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Confirmed: Story = {};

function preview(view: Parameters<typeof fanNotice>[0]['view']) {
  return (
    <div className='w-96'>
      <Banner
        {...fanNotice({ view, confirm: async () => {}, resend: undefined })}
      />
    </div>
  );
}

export const ConfirmUpdates: Story = { render: () => preview('confirm') };
export const SendFailed: Story = { render: () => preview('failed') };
export const Resending: Story = { render: () => preview('sending') };
export const Loading: Story = { render: () => preview('saving') };
export const ErrorExpired: Story = { render: () => preview('invalid') };
export const PartialSignup: Story = { render: () => preview('pending') };
export const Offline: Story = { render: () => preview('retry') };
export const Empty: Story = {
  render: () => {
    globalThis.history.replaceState({}, '', '/tim');
    return <SubscriptionConfirmedBanner />;
  },
};

/** RTL: the success banner mirrors its icon, copy and dismiss control. */
export const RtlConfirmed: Story = {
  render: () => {
    globalThis.history.replaceState({}, '', '/tim?subscribed=confirmed');
    return (
      <div className='w-96' dir='rtl'>
        <SubscriptionConfirmedBanner />
      </div>
    );
  },
};
