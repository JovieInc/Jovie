import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { LyricRow } from './LyricRow';

/**
 * State coverage for one lyric line. The row renders an `<li>`, so every story
 * stages it inside a real `<ul>` on the shell surface. Default lives in
 * LyricRow.stories.tsx.
 */
const meta = {
  title: 'Shell/LyricRow States',
  component: LyricRow,
  parameters: { layout: 'centered' },
  render: args => (
    <ul className='w-full max-w-2xl list-none space-y-5 bg-base px-6 py-10'>
      <LyricRow {...args} />
    </ul>
  ),
  args: {
    line: { startSec: 12, text: 'Sunlight through the skyline glass' },
    index: 0,
    isActive: false,
    isFocused: false,
    editing: false,
    onFocus: fn(),
    onSeek: fn(),
    onStamp: fn(),
    onChangeText: fn(),
  },
} satisfies Meta<typeof LyricRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a timed line whose text has not been written yet. */
export const EmptyLineText: Story = {
  args: {
    line: { startSec: 0, text: '' },
  },
};

/** LongContent: a line far longer than the displayed width. */
export const LongContentLine: Story = {
  args: {
    line: {
      startSec: 64,
      text: 'And the city keeps its promises in neon while the last train leaves without us again and again',
    },
  },
};

/** RtlOverflow: the lyric list inside a right-to-left lyric sheet. */
export const RtlArabicFrame: Story = {
  render: args => (
    <ul
      dir='rtl'
      lang='ar'
      className='w-full max-w-2xl list-none space-y-5 bg-base px-6 py-10'
    >
      <LyricRow {...args} />
    </ul>
  ),
};
