import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';
import { ArtistNotificationsReleaseEmail } from './ArtistNotificationsReleaseEmail';

const meta = {
  title: 'Marketing/Artist Notifications/ArtistNotificationsProofSection',
  component: ArtistNotificationsProofSection,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    headline: ARTIST_NOTIFICATIONS_COPY.reactivation.headline,
    body: ARTIST_NOTIFICATIONS_COPY.reactivation.subhead,
    sectionId: 'feature-split',
    sectionVariant: 'editorial',
    sectionOccurrence: 'release-email',
    children: <ArtistNotificationsReleaseEmail />,
  },
} satisfies Meta<typeof ArtistNotificationsProofSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReleaseEmail: Story = {};
