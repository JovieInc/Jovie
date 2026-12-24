import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ArtistNotificationsHero } from './ArtistNotificationsHero';

const HERO = ARTIST_NOTIFICATIONS_COPY.hero;

/** Rendered states of the notifications hero; the default lives in ArtistNotificationsHero.stories.tsx. */
const meta = {
  title: 'Marketing/Artist Notifications/ArtistNotificationsHero States',
  component: ArtistNotificationsHero,
  parameters: { layout: 'fullscreen' },
  args: { hero: HERO },
} satisfies Meta<typeof ArtistNotificationsHero>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long content: a headline, sentence and action label that wrap. */
export const LongContentHeadline: Story = {
  args: {
    hero: {
      ...HERO,
      headline:
        'Reach every listener who ever opened your profile, on autopilot',
      subhead:
        'Jovie notices new music and nearby shows and tells the fans who asked to hear about them, without a campaign to write or a list to export.',
      primaryCtaLabel: 'Claim Your Profile and turn on notifications',
    },
  },
};

/** Right-to-left: Arabic hero copy in an Arabic document direction. */
export const RtlArabic: Story = {
  args: {
    hero: {
      ...HERO,
      headline: 'تصل إلى المستمعين. تلقائيًا.',
      subhead: 'إشعارات للموسيقى الجديدة والحفلات القريبة.',
      primaryCtaLabel: 'احجز صفحتك',
      quietLinkLabel: 'كيف يعمل',
    },
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
