import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileFeaturedShelf } from './ProfileFeaturedShelf';

const meta = {
  title: 'Profile/ProfileFeaturedShelf',
  component: ProfileFeaturedShelf,
  parameters: {
    layout: 'fullscreen',
    themes: { themeOverride: 'dark' },
  },
  args: {
    artistHandle: 'artist',
    renderMode: 'preview',
    release: {
      title: 'Night Ferry',
      slug: 'night-ferry',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseType: 'single',
      releaseDate: '2026-12-12T00:00:00.000Z',
    },
  },
  decorators: [
    Story => (
      <div className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileFeaturedShelf>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Partial: no picture, so the square drops and Listen goes full width. */
export const PartialNoArtwork: Story = {
  args: { release: { ...meta.args.release, artworkUrl: null } },
};

export const ErrorBrokenCover: Story = {
  args: {
    release: {
      ...meta.args.release,
      artworkUrl: '/renders/missing-featured-shelf-cover.png',
    },
  },
};

export const LongReleaseTitle: Story = {
  args: {
    release: {
      ...meta.args.release,
      title: 'Glass Coast (Harbour Lights Remix)',
      slug: 'glass-coast',
    },
  },
};

/** RTL: the shelf mirrors under a right-to-left document. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
};
