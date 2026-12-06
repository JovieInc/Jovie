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

/** Empty: no filename and none in the URL, so the chip reads Video. */
export const EmptyName: Story = {
  args: { url: '/uploads/', name: undefined },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Play video: Video' })
    ).toBeInTheDocument();
  },
};

/** Partial: no name was sent, so the label comes from the stored URL. */
export const PartialFromUrl: Story = {
  args: { url: '/uploads/rehearsal-cut.mov', name: undefined },
};

/** Long content: a long filename truncates inside the chip. */
export const LongContentName: Story = {
  args: {
    name: 'Final final rehearsal take recorded at the warehouse with the full band and the new lighting rig v7.mp4',
  },
};

/** RTL: a right-to-left filename in a right-to-left transcript. */
export const RtlName: Story = {
  args: { name: 'تسجيل الاستوديو النهائي مع الفرقة الكاملة.mp4' },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
