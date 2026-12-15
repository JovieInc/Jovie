import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { SocialIconRowMark } from './SocialIconRowMark';

/**
 * State coverage for the platform row mark; the filled look lives in
 * SocialIconRowMark.stories.tsx.
 */
const meta = {
  title: 'Atoms/SocialIconRowMark States',
  component: SocialIconRowMark,
} satisfies Meta<typeof SocialIconRowMark>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a platform with no published mark renders nothing, not a blank chip. */
export const EmptyUnpublishedPlatform: Story = {
  args: { platform: 'not-a-real-platform' },
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelector('[data-testid="social-icon-row-mark"]')
    ).toBeNull();
  },
};
