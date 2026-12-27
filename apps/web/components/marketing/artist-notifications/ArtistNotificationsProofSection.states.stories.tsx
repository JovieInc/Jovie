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
    sectionOccurrence: 'profile-home',
    children: (
      <MobileWebScreen className='an-phone'>
        <ArtistNotificationsPicture
          shot={getProductShot('notifications-profile-home')}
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
    headline: 'Every listener who opens your profile has one place to sign up.',
    body: 'Listeners enter an email address, confirm it with a six-digit code, and join the audience you see in Jovie next to everyone who signed up before them.',
  },
};

/** Right-to-left: Arabic copy in an Arabic document direction. */
export const RtlArabic: Story = {
  args: {
    headline: 'المستمعون يسجلون في صفحتك.',
    body: 'بريد إلكتروني واحد ورمز للتأكيد.',
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
