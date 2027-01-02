import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { sampleVideos } from './artist-video-fixtures';
import { ProfileVideoRows } from './ProfileVideoRows';

const meta = {
  title: 'Profile/Views/ProfileVideoRows',
  component: ProfileVideoRows,
  args: { videos: sampleVideos(4) },
  decorators: [
    Story => (
      <div className='dark bg-base p-5 text-primary'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileVideoRows>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = { args: { videos: [] } };
export const Single: Story = { args: { videos: sampleVideos(1) } };
export const Two: Story = { args: { videos: sampleVideos(2) } };
export const Fifty: Story = { args: { videos: sampleVideos(50) } };
export const TwoHundred: Story = { args: { videos: sampleVideos(200) } };
export const BrokenPicture: Story = {
  args: {
    videos: [{ ...sampleVideos(1)[0], thumbnail: 'data:image/png,broken' }],
  },
};
