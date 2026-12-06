import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect } from 'react';
import { toast } from '@/components/feedback/toast';
import { getReleaseDayNotificationHtml } from '@/lib/email/templates/release-day-notification';
import { getNotificationSubscribeSuccessMessage } from '@/lib/notifications/client';

/**
 * What a fan sees from an artist: the release-day email, rendered from the
 * exact template the send cron uses, and the confirmation toast after they
 * turn on notifications from a profile.
 */
function ReleaseDayEmail() {
  const html = getReleaseDayNotificationHtml({
    artistName: 'Luna Vale',
    releaseTitle: 'Night Drive',
    artworkUrl: null,
    username: 'lunavale',
    slug: 'night-drive',
    streamingLinks: [
      {
        providerId: 'spotify',
        url: 'https://open.spotify.com/album/night-drive',
      },
    ],
    subscriberName: 'Sam',
  });
  return (
    <iframe
      title='Release day email'
      srcDoc={html}
      className='block h-[900px] w-full border-0'
    />
  );
}

function SubscribeToast({ children }: { readonly children?: ReactNode }) {
  useEffect(() => {
    toast.success(getNotificationSubscribeSuccessMessage('email'), {
      duration: Infinity,
    });
    return () => {
      toast.dismiss();
    };
  }, []);
  return (
    <p className='rounded-lg border border-subtle bg-surface-0 p-4 text-sm text-primary-token'>
      {children ?? 'Profile'}
    </p>
  );
}

const meta = {
  title: 'Pages/Fan Notifications',
  component: ReleaseDayEmail,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ReleaseDayEmail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReleaseDay: Story = {};

export const SubscribeConfirmation: Story = {
  render: () => <SubscribeToast />,
  parameters: { layout: 'centered' },
};
