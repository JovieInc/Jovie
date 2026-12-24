import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { ArtistProfileHeroProfile } from './ArtistProfileHeroProfile';

const meta = {
  title: 'Marketing/Artist Profile/ArtistProfileHeroProfile',
  component: ArtistProfileHeroProfile,
  parameters: {
    layout: 'centered',
  },
  args: {
    label: ARTIST_PROFILE_COPY.hero.productLabel,
  },
  decorators: [
    Story => (
      <div className='h-dvh w-96'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ArtistProfileHeroProfile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LiveProfile: Story = {};
