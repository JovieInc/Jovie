import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { ReviewCanvasOverlay } from './ReviewCanvasOverlay';

/**
 * State coverage for the mark overlay; the default look lives in
 * ReviewCanvasOverlay.stories.tsx.
 */
const meta = {
  title: 'Features/Admin/ReviewInbox/ReviewCanvasOverlay States',
  component: ReviewCanvasOverlay,
  decorators: [
    Story => (
      <div className='relative aspect-video w-96 rounded-lg border border-subtle bg-surface-1'>
        <Story />
      </div>
    ),
  ],
  args: {
    savedStrokes: [],
    draftStrokes: [],
    activeStroke: null,
    pins: [],
    stale: false,
  },
} satisfies Meta<typeof ReviewCanvasOverlay>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no saved mark, no draft and no pin leaves the asset unobstructed. */
export const Empty: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelectorAll('[data-testid="review-canvas-pin"]')
    ).toHaveLength(0);
  },
};

/** Long content: a dense stroke and fifty numbered pins stay inside the frame. */
export const LongContent: Story = {
  args: {
    savedStrokes: [
      {
        id: 'dense',
        points: Array.from(
          { length: 40 },
          (_, index) =>
            [0.05 + index * 0.02, index % 2 === 0 ? 0.2 : 0.8] as const
        ),
      },
    ],
    activeStroke: [
      [0.1, 0.1],
      [0.9, 0.9],
    ],
    pins: Array.from({ length: 50 }, (_, index) => ({
      id: `pin-${index}`,
      x: 0.1 + (index % 10) * 0.08,
      y: 0.15 + Math.floor(index / 10) * 0.14,
      note: `Long pin ${index + 1}: the crop, radius and label all need another pass before this can ship.`,
      author: index % 2 === 0 ? ('founder' as const) : ('agent' as const),
      label: index + 1,
    })),
  },
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelectorAll('[data-testid="review-canvas-pin"]')
    ).toHaveLength(50);
  },
};

/** RTL overflow: an Arabic document keeps the pins on their pixels. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    pins: [
      {
        id: 'pin-rtl',
        x: 0.3,
        y: 0.4,
        note: 'اقتطع الصورة أعلى قليلاً حتى لا تتداخل مع العنوان',
        author: 'founder',
        label: 1,
      },
    ],
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTitle(/اقتطع/)).toBeVisible();
  },
};
