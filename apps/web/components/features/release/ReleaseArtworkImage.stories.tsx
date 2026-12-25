import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';
import { ReleaseArtworkImage } from './ReleaseArtworkImage';

const meta = {
  title: 'Features/Release/ReleaseArtworkImage',
  component: ReleaseArtworkImage,
  parameters: { layout: 'centered' },
  args: {
    src: FEATURE_DEMO_RELEASE.coverSrc,
    alt: `${FEATURE_DEMO_RELEASE.title} cover art`,
    size: 48,
    className: 'size-12',
  },
} satisfies Meta<typeof ReleaseArtworkImage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Thumbnail: Story = {};

export const Hero: Story = {
  args: { size: 272, className: 'w-72' },
};
