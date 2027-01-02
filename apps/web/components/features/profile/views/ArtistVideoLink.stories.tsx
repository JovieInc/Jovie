import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistVideoLink } from './ArtistVideoLink';
import { sampleVideos } from './artist-video-fixtures';

const [video] = sampleVideos(1);

const meta = {
  title: 'Profile/Views/ArtistVideoLink',
  component: ArtistVideoLink,
  args: { video, layout: 'row' },
  decorators: [
    Story => (
      <div className='dark bg-base p-5 text-primary'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ArtistVideoLink>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Row: Story = {};
export const Shelf: Story = { args: { layout: 'shelf' } };
export const NoPicture: Story = {
  args: { video: { ...video, thumbnail: null } },
};
