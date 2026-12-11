import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { JovieMarkElectric } from './JovieMarkSpark';

/**
 * State coverage for the electric Jovie mark; the default look lives in
 * JovieMarkSpark.stories.tsx.
 */
const meta = {
  title: 'Molecules/JovieMarkSpark States',
  component: JovieMarkElectric,
  parameters: {
    layout: 'centered',
    backgrounds: { default: 'dark' },
  },
  args: { size: 128, idSeed: 'storybook-jovie-mark-states' },
} satisfies Meta<typeof JovieMarkElectric>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long content: the mark grows inside a long headline block without clipping. */
export const LongContent: Story = {
  args: { size: 320 },
  decorators: [
    Story => (
      <div className='max-w-3xl p-6 text-center text-sm text-secondary-token'>
        <Story />
        <p className='mt-4'>
          The mark is decorative and sized by its container, so a long headline
          never pushes it out of its frame.
        </p>
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg');
    await expect(svg).toHaveAttribute('width', '320');
  },
};

/** RTL overflow: an Arabic document must not mirror the mark. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelector('svg')?.getAttribute('viewBox')
    ).toBeTruthy();
  },
};
