import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SkeletonLoaderO } from './SkeletonLoaderO';

const meta = {
  title: 'Organisms/SkeletonLoaderO',
  component: SkeletonLoaderO,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof SkeletonLoaderO>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Appears after 400 ms, turns three times (3.75 s), then holds still with
 * "Still loading". Reload the story to watch the whole sequence.
 */
export const InSkeletonHeader: Story = {
  render: () => (
    <div className='flex h-10 w-72 items-center gap-2 rounded-lg bg-base px-3'>
      <div className='skeleton h-4 w-20 rounded' />
      <SkeletonLoaderO className='ml-auto' />
    </div>
  ),
};
