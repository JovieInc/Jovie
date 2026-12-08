import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FaceReviewPanel } from './FaceReviewPanel';

const release = {
  title: 'First Light',
  artworkUrl: '/img/releases/first-light.jpg',
  artworkKey: 'a'.repeat(64),
  faces: [],
};

const meta = {
  title: 'App/Releases/Face Approvals',
  component: FaceReviewPanel,
  parameters: { layout: 'fullscreen' },
  args: {
    release,
    save: async () => 'saved',
  },
} satisfies Meta<typeof FaceReviewPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RecordedApprovals: Story = {
  args: {
    release: {
      ...release,
      faces: [
        { number: 1, status: 'approved' },
        { number: 2, status: 'unapproved' },
      ],
    },
  },
};

export const NoRecordedFaces: Story = {};

export const MissingArtwork: Story = {
  args: {
    release: { ...release, artworkUrl: null, artworkKey: null },
  },
};
