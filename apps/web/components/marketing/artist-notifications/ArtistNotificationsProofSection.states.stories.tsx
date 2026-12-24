import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MobileWebScreen } from '@/components/marketing/device/DeviceScreen';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';
import { ArtistNotificationsProofSection } from './ArtistNotificationsProofSection';

/** Rendered states of the proof section; the default lives in ArtistNotificationsProofSection.stories.tsx. */
const meta = {
  title:
    'Marketing/Artist Notifications/ArtistNotificationsProofSection States',
  component: ArtistNotificationsProofSection,
  parameters: { layout: 'fullscreen' },
  args: {
    headline: ARTIST_NOTIFICATIONS_COPY.benefits.headline,
    body: ARTIST_NOTIFICATIONS_COPY.benefits.body,
    sectionId: 'feature-split',
    sectionVariant: 'editorial',
    sectionOccurrence: 'release-page',
    children: (
      <MobileWebScreen className='an-phone'>
        <ArtistNotificationsPicture
          shot={getProductShot('notifications-release-page')}
          sizes='390px'
          className='an-phone__img'
        />
      </MobileWebScreen>
    ),
  },
} satisfies Meta<typeof ArtistNotificationsProofSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the headline and sentence with no picture. */
export const EmptyPicture: Story = {
  args: { children: null },
};

/** Long content: a headline and sentence that wrap. */
export const LongContent: Story = {
  args: {
    headline: 'Every listener hears about every release, automatically.',
    body: 'Notifications go out for new music, nearby shows and every moment worth a return visit, without a campaign to write or a list to export.',
  },
};

/** Right-to-left: Arabic copy in an Arabic document direction. */
export const RtlArabic: Story = {
  args: {
    headline: 'تصل إلى المستمعين تلقائيًا.',
    body: 'إشعارات للموسيقى الجديدة والحفلات القريبة.',
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
