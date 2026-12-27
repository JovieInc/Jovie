import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { LegacySocialLink } from '@/types/db';
import { ProfileDesktopHero } from './ProfileDesktopHero';

const SOCIAL_LINKS = [
  {
    id: 'instagram-1',
    platform: 'instagram',
    url: 'https://instagram.com/timwhite',
  },
  {
    id: 'youtube-1',
    platform: 'youtube',
    url: 'https://youtube.com/@timwhite',
  },
] as LegacySocialLink[];

const meta = {
  title: 'Profile/ProfileDesktopHero',
  component: ProfileDesktopHero,
  parameters: { layout: 'fullscreen' },
  args: {
    banner: null,
    portraitUrl: '/images/avatars/tim-white.jpg',
    artistName: 'Tim White',
    isVerified: true,
    profileHref: '/tim',
    subtitle: 'Take Me Over',
    socialLinks: SOCIAL_LINKS,
  },
  decorators: [
    Story => (
      <div className='min-h-dvh bg-base p-6'>
        <div className='mx-auto w-full max-w-(--profile-desktop-content-max)'>
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileDesktopHero>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No banner: a circular portrait beside the name. */
export const Portrait: Story = {};

/** A real wide banner fills the hero; the portrait stays a smaller circle. */
export const WideBanner: Story = {
  args: {
    banner: {
      url: '/images/mock-profile/banner-wide.webp',
      width: 2400,
      height: 800,
    },
  },
};

/** No photo: the circle keeps its place with the avatar placeholder. */
export const MissingPortrait: Story = {
  args: { portraitUrl: null, isVerified: false },
};

/** A long name wraps to two lines beside the circle. */
export const LongName: Story = {
  args: { artistName: 'The Extraordinary Midnight Radio Orchestra' },
};

/** No social links: the action row holds only the primary action. */
export const EmptySocialLinks: Story = {
  args: { socialLinks: [] },
};

/** Right to left: the circle leads on the right and the name wraps. */
export const RtlOverflow: Story = {
  args: {
    artistName: 'أوركسترا راديو منتصف الليل الاستثنائية',
    subtitle: 'خذني بعيدًا',
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
