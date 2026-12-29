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
} satisfies Meta<typeof SubscriptionConfirmedBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Confirmed: Story = { render: () => preview('confirmed') };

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
export const PermissionDeniedInvalidLink: Story = {
  render: () => preview('invalid'),
};
export const ErrorExpired: Story = { render: () => preview('invalid') };
export const PartialSignup: Story = { render: () => preview('pending') };
export const Offline: Story = { render: () => preview('retry') };
export const Empty: Story = {
  render: () => {
    globalThis.history.replaceState({}, '', '/ivo');
    return <SubscriptionConfirmedBanner />;
  },
};

export const RtlConfirmed: Story = {
  render: () => <div dir='rtl'>{preview('confirmed')}</div>,
};
