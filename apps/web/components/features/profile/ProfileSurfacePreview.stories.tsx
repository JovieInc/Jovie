import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getIvoProfileFixture } from '@/features/demo/demo-ivo-profile-fixture';
import { ProfileSurfacePreview } from './ProfileSurfacePreview';

const PROFILE = getIvoProfileFixture(false);

const meta = {
  title: 'Profile/ProfileSurfacePreview',
  component: ProfileSurfacePreview,
  parameters: {
    layout: 'centered',
  },
  args: {
    artist: PROFILE.artist,
    socialLinks: PROFILE.socialLinks,
    latestRelease: PROFILE.latestRelease,
    releases: PROFILE.releases,
    genres: PROFILE.artist.genres,
    profileHref: `/${PROFILE.artist.handle}`,
  },
  decorators: [
    Story => (
      <div className='h-180 w-96 overflow-hidden'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileSurfacePreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithoutHeaderSocialLinks: Story = {
  args: { hideHeaderSocialLinks: true },
};

export const EmptyNoReleases: Story = {
  args: { latestRelease: null, releases: [], genres: null },
};

export const PartialNoPhoto: Story = {
  args: { artist: { ...PROFILE.artist, image_url: undefined } },
};

export const LongContent: Story = {
  args: {
    artist: {
      ...PROFILE.artist,
      name: 'The Extraordinarily Long Named Midnight Orchestra Collective',
    },
  },
};

export const Rtl: Story = {
  args: { artist: { ...PROFILE.artist, name: 'فرقة منتصف الليل' } },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='h-full'>
        <Story />
      </div>
    ),
  ],
};
