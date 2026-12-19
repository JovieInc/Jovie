import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { YOUTUBE_THUMBNAILS_COPY } from '@/data/youtubeThumbnailsCopy';
import { MarketingFeatureGrid } from './MarketingFeatureGrid';
import { MarketingTextSectionIntro } from './MarketingTextSectionIntro';

const meta = {
  title: 'Marketing/MarketingTextSectionIntro',
  component: MarketingTextSectionIntro,
  args: {
    eyebrow: YOUTUBE_THUMBNAILS_COPY.workflow.eyebrow,
    title: YOUTUBE_THUMBNAILS_COPY.workflow.title,
    titleId: 'story-intro-heading',
    body: YOUTUBE_THUMBNAILS_COPY.workflow.body,
    align: 'center',
  },
} satisfies Meta<typeof MarketingTextSectionIntro>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Centered: Story = {};

export const WithFeatureGrid: Story = {
  args: {
    align: 'start',
    body: undefined,
    eyebrow: YOUTUBE_THUMBNAILS_COPY.safeguards.eyebrow,
    title: YOUTUBE_THUMBNAILS_COPY.safeguards.title,
    children: (
      <MarketingFeatureGrid items={YOUTUBE_THUMBNAILS_COPY.safeguards.items} />
    ),
  },
};
