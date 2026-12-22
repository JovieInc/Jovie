import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { marketingFullscreenParameters } from '@/components/marketing/storybook/marketingStoryMeta';
import BlogPostLoading from './[slug]/loading';
import { BlogSkeletonBars } from './components/BlogSkeletonBars';
import BlogIndexLoading from './loading';

const meta = {
  title: 'Marketing/Routes/BlogLoading',
  component: BlogSkeletonBars,
  parameters: marketingFullscreenParameters,
  args: {
    className: 'space-y-2',
    bars: [
      'h-3 w-24 skeleton motion-reduce:animate-none rounded',
      'h-7 w-3/4 skeleton motion-reduce:animate-none rounded',
      'h-4 w-full skeleton motion-reduce:animate-none rounded',
      'h-4 w-2/3 skeleton motion-reduce:animate-none rounded',
    ],
  },
} satisfies Meta<typeof BlogSkeletonBars>;

export default meta;
type Story = StoryObj<typeof meta>;

/** /blog while posts load: hero, featured post and the two-column grid. */
export const BlogIndex: Story = {
  render: () => <BlogIndexLoading />,
};

/** /blog/[slug] while the article loads: header and paragraph bars. */
export const BlogPost: Story = {
  render: () => <BlogPostLoading />,
};

/** One stack of skeleton bars, as the featured post card uses it. */
export const Bars: Story = {};
