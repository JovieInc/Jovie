import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { ArtistProfileLandingPage } from './ArtistProfileLandingPage';

const meta = {
  title: 'Marketing/Artist Profile/ArtistProfileLandingPage',
  component: ArtistProfileLandingPage,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    copy: ARTIST_PROFILE_COPY,
    logoPlacement: { page: '/artist-profiles' },
  },
} satisfies Meta<typeof ArtistProfileLandingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullPage: Story = {};
