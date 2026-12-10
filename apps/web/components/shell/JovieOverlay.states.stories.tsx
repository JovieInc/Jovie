import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { JovieOverlay } from './JovieOverlay';

/** State coverage for the push-to-talk overlay; Default lives in JovieOverlay.stories.tsx. */
const meta = {
  title: 'Shell/JovieOverlay States',
  component: JovieOverlay,
  parameters: { layout: 'fullscreen' },
  args: { listening: true },
} satisfies Meta<typeof JovieOverlay>;

export default meta;
type Story = StoryObj<typeof meta>;

/** RtlOverflow: the overlay mounts inside a right-to-left shell chrome. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar' className='fixed inset-0'>
      <JovieOverlay {...args} />
    </div>
  ),
};
