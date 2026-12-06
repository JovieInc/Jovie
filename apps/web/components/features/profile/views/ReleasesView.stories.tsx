import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleasesView } from './ReleasesView';

const meta = {
  title: 'Profile/ReleasesView',
  component: ReleasesView,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-80 max-w-full bg-(--profile-drawer-bg)'>
        <Story />
      </div>
    ),
  ],
  args: {
    artistId: 'artist-1',
    artistHandle: 'tim',
    artistName: 'Tim White',
    releases: [
      {
        id: 'release-1',
        title: 'Never Say A Word',
        slug: 'never-say-a-word',
        releaseType: 'single',
        releaseDate: '2026-03-10T00:00:00.000Z',
        revealDate: null,
        artworkUrl: null,
        artistNames: ['Tim White'],
      },
    ],
  },
} satisfies Meta<typeof ReleasesView>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

type Story = StoryObj<typeof meta>;

export const Empty: Story = { args: { releases: [] } };

export const LongContent: Story = {
  args: {
    releases: [
      {
        ...meta.args.releases[0],
        title:
          'A release with a long title that needs to fit alongside its badges on a narrow screen',
        releaseType: 'music_video',
        artistNames: [
          'Tim White',
          'A collaborator with a long artist name',
          'Another collaborator',
        ],
      },
    ],
  },
};

export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' className='w-full'>
        <Story />
      </div>
    ),
  ],
  args: {
    releases: [
      {
        ...meta.args.releases[0],
        title: 'عنوان إصدار موسيقي طويل لاختبار اقتطاع النص في مساحة ضيقة',
        artistNames: ['Tim White', 'فنان ضيف'],
      },
    ],
  },
};

export const ArtworkUnavailable: Story = {
  args: {
    releases: [
      { ...meta.args.releases[0], artworkUrl: '/missing-release-cover.png' },
    ],
  },
};
