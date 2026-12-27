import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';

const meta = {
  title: 'Marketing/Artist Notifications/ArtistNotificationsProofSection',
  component: ArtistNotificationsProofSection,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    headline: ARTIST_NOTIFICATIONS_COPY.capture.headline,
    body: ARTIST_NOTIFICATIONS_COPY.capture.subhead,
    sectionOccurrence: 'audience-growth',
    children: (
      <div className='an-screen'>
        <ArtistNotificationsPicture
          shot={getProductShot('notifications-audience')}
          sizes='92vw'
          className='an-screen__img'
        />
      </div>
    ),
  },
} satisfies Meta<typeof ArtistNotificationsProofSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AudienceGrowth: Story = {};
