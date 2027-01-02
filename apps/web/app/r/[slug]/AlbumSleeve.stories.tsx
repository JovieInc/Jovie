import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AlbumSleeve } from './AlbumSleeve';
import '@/components/features/release/SmartLinkShell.surface.css';

const tracks = [
  {
    title: 'Half Light',
    slug: 'half-light',
    trackNumber: 1,
    durationMs: 188000,
  },
  {
    title: 'Over Water',
    slug: 'over-water',
    trackNumber: 2,
    durationMs: 192000,
  },
];
const meta = {
  title: 'Public/Release/AlbumSleeve',
  component: AlbumSleeve,
  args: { album: { totalTracks: 2, tracks }, href: '/ari-vale/shore' },
  decorators: [
    Story => (
      <div className='release-stage relative flex min-h-dvh justify-center pt-8'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AlbumSleeve>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = { args: { album: { tracks: [] } } };
export const Partial: Story = { args: { album: { totalTracks: 5, tracks } } };
export const LongContent: Story = {
  args: {
    album: {
      totalTracks: 2,
      tracks: tracks.map(track => ({
        ...track,
        title: `${track.title} (Live from the Northern Waterfront at Midnight)`,
      })),
    },
  },
};
export const RtlOverflow: Story = {
  args: LongContent.args,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
