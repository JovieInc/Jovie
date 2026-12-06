import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { VideoAttachmentChip } from './VideoAttachmentChip';

const meta = {
  title: 'Jovie/VideoAttachmentChip',
  component: VideoAttachmentChip,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='w-80 bg-base p-3'>
        <Story />
      </div>
    ),
  ],
  args: {
    url: '/demo/jovie-demo.mp4',
    name: 'Studio take.mp4',
  },
} satisfies Meta<typeof VideoAttachmentChip>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A sent video plays in the media canvas when pressed. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Play video: Studio take.mp4',
      })
    ).toBeInTheDocument();
  },
};

/** On dark: the same chip on a dark surface. */
export const OnDarkTone: Story = {
  args: { tone: 'onDark' },
};
