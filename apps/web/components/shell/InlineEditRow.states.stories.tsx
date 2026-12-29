import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { InlineEditRow } from './InlineEditRow';

/** State coverage for the label/value edit row; Default lives in InlineEditRow.stories.tsx. */
const meta = {
  title: 'Shell/InlineEditRow States',
  component: InlineEditRow,
  decorators: [
    (Story, { parameters }) => (
      <dl
        dir={parameters.direction}
        lang={parameters.language}
        className='m-0 w-72'
      >
        <Story />
      </dl>
    ),
  ],
  args: {
    label: 'BPM',
    value: '124',
    valueTone: 'tabular',
    sourceLabel: 'Measured',
    onCommit: fn(),
  },
} satisfies Meta<typeof InlineEditRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a field whose source has no value yet, so it paints the empty glyph. */
export const EmptyValue: Story = {
  args: {
    label: 'ISRC',
    value: '',
    valueTone: 'mono',
  },
};

/** Partial: read-only row with no commit handler and no source label. */
export const PartialReadOnly: Story = {
  args: {
    label: 'ID',
    value: 'trk_01HR2XQ',
    valueTone: 'tabular',
    sourceLabel: undefined,
    onCommit: undefined,
  },
};

/** LongContent: a value longer than the row, which truncates in place. */
export const LongContentValue: Story = {
  args: {
    label: 'Title',
    value:
      'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)',
  },
};

/** RtlOverflow: the same row inside a right-to-left detail list. */
export const RtlArabicFrame: Story = {
  parameters: { direction: 'rtl', language: 'ar' },
};
