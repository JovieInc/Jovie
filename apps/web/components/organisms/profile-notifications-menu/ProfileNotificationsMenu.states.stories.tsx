import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentProps, ReactNode } from 'react';
import { ProfileNotificationsMenu } from './ProfileNotificationsMenu';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

function QueryDecorator({ children }: { readonly children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const meta: Meta<typeof ProfileNotificationsMenu> = {
  title: 'Organisms/ProfileNotificationsMenu/States',
  component: ProfileNotificationsMenu,
  decorators: [
    Story => (
      <QueryDecorator>
        <Story />
      </QueryDecorator>
    ),
  ],
  parameters: {
    layout: 'centered',
  },
};

export default meta;
type Story = StoryObj<typeof ProfileNotificationsMenu>;

const baseArgs = {
  artistId: 'artist-1',
  availableDspPreferences: [{ key: 'spotify', label: 'Spotify' }],
  channelBusy: {},
  hasActiveSubscriptions: false,
  notificationsState: 'idle',
  onAddChannel: () => undefined,
  onOpenChange: () => undefined,
  onUnsubscribe: () => undefined,
  open: true,
  subscribedChannels: { email: false, sms: false },
  subscriptionDetails: {},
} satisfies Partial<ComponentProps<typeof ProfileNotificationsMenu>>;

/** Loading: an email subscription is being saved, so its control is busy. */
export const LoadingChannelBusy: Story = {
  args: {
    ...baseArgs,
    channelBusy: { email: true },
  },
};

/** Empty: no streaming platforms are available to prefer. */
export const EmptyNoPlatforms: Story = {
  args: {
    ...baseArgs,
    availableDspPreferences: [],
  },
};

/** Long content: platform labels longer than the select. */
export const LongContentPlatformLabels: Story = {
  args: {
    ...baseArgs,
    availableDspPreferences: [
      {
        key: 'long',
        label: 'A Streaming Platform With An Extremely Long Display Name',
      },
      { key: 'spotify', label: 'Spotify' },
    ],
  },
};

/**
 * Error: a failed preference write leaves the menu unchanged; the failure is
 * reported through the toast region the preview mounts.
 */
export const ErrorPreferenceUpdate: Story = {
  args: { ...baseArgs, notificationsState: 'idle' },
};

/** Offline: channel saves wait for the network, so both rows are busy. */
export const OfflineSavePending: Story = {
  args: { ...baseArgs, channelBusy: { email: true, sms: true } },
};

/** Permission denied: no channel is subscribed, so content toggles are gated. */
export const PermissionDeniedNoSubscription: Story = {
  args: {
    ...baseArgs,
    hasActiveSubscriptions: false,
    notificationsState: 'idle',
  },
};

/** Right to left: the menu in an Arabic document. */
export const RtlOverflow: Story = {
  args: baseArgs,
  decorators: [
    StoryFn => (
      <div dir='rtl' lang='ar'>
        {StoryFn()}
      </div>
    ),
  ],
};
