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
      headline: 'Turn every visit to your profile into a sign-up you can see',
      subhead:
        'Listeners enter an email address on your Jovie profile and confirm it with a six-digit code, and you see how many people join.',
      primaryCtaLabel: 'Claim Your Profile and share the link',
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
