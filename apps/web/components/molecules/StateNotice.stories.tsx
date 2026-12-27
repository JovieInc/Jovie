import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CreditCard, Lock, Music } from 'lucide-react';
import { StateNotice } from './StateNotice';

const noop = () => undefined;

const meta = {
  title: 'UI/Molecules/StateNotice',
  component: StateNotice,
  parameters: { layout: 'padded' },
  decorators: [
    Story => (
      <div className='max-w-xl'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StateNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Row: Story = {
  args: {
    state: 'card-failed',
    title: 'Jovie Pro',
    detail: 'Off since your card didn’t go through',
    icon: <CreditCard aria-hidden />,
    action: { label: 'Update Card', onClick: noop },
  },
};

export const RowProgress: Story = {
  args: {
    state: 'music-importing',
    title: 'Bringing in your music',
    icon: <Music aria-hidden />,
    progress: { done: 12, total: 48 },
  },
};

export const LoadingUnknownTotal: Story = {
  args: {
    state: 'music-importing',
    title: 'Bringing in your music',
    icon: <Music aria-hidden />,
    progress: true,
  },
};

export const PermissionDeniedNeedsPro: Story = {
  args: {
    state: 'needs-pro',
    title: 'Pro opens these before release day',
    icon: <Lock aria-hidden />,
    quiet: { label: 'Get Pro', href: '/billing' },
  },
};

export const Bar: Story = {
  args: {
    state: 'messages-out',
    shape: 'bar',
    title: 'That’s your 15 messages this week',
    detail: 'Pro gives you 70 a week, for $20 a month',
    action: { label: 'Get Pro', href: '/billing' },
  },
};

export const BarTwoActions: Story = {
  args: {
    state: 'update-ready',
    shape: 'bar',
    title: 'A new Jovie is ready',
    detail: 'Takes a few seconds, and you stay on this page',
    quiet: { label: 'Later', onClick: noop },
    action: { label: 'Update', onClick: noop },
  },
};

export const Pending: Story = {
  args: {
    ...Bar.args,
    action: { label: 'Update Card', onClick: noop, pending: true },
  },
};

export const ErrorSectionFailed: Story = {
  args: {
    state: 'section-failed',
    shape: 'panel',
    title: 'They didn’t load',
    quiet: { label: 'Try Again', onClick: noop },
  },
};

export const EmptyPanel: Story = {
  args: {
    state: 'section-failed',
    shape: 'panel',
    title: 'Shows once people visit',
    quiet: { label: 'Copy Link', onClick: noop },
  },
};

export const PartialImport: Story = {
  args: {
    state: 'music-importing',
    title: 'Some links are missing',
    detail: '3 songs',
    icon: <Music aria-hidden />,
    quiet: { label: 'See Them', onClick: noop },
  },
};

export const Offline: Story = {
  args: {
    state: 'offline',
    shape: 'bar',
    title: 'You’re offline',
    detail: 'Keep this open. Changes save when you’re back.',
  },
};

export const Fan: Story = {
  args: {
    state: 'song-not-out',
    shape: 'fan',
    title: 'Not out yet',
    detail: 'Get it the day it is.',
    action: { label: 'Get Alerts', onClick: noop },
    quiet: { label: 'More Music', href: '/artist' },
  },
};

export const LongContentNarrow: Story = {
  args: {
    ...Bar.args,
    title: 'Your card didn’t go through for the third time this month',
    detail:
      'Pro is off until a payment works, and everything you made is still here',
  },
  decorators: [
    Story => (
      <div className='w-80'>
        <Story />
      </div>
    ),
  ],
};

export const Rtl: Story = {
  args: {
    state: 'offline',
    shape: 'bar',
    title: 'أنت غير متصل',
    detail: 'ستُحفظ التغييرات عند عودتك',
  },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
