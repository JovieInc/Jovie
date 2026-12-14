import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import { DatePicker } from './DatePicker';

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar' className='w-64'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the release date field: an empty value, a placeholder
 * wider than the field, and the trigger in a right-to-left layout.
 */
const meta = {
  title: 'Molecules/DatePicker/States',
  component: DatePicker,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-64'>
        <Story />
      </div>
    ),
  ],
  args: {
    value: '2026-11-14',
    onChange: fn(),
  },
} satisfies Meta<typeof DatePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: no stored value, so the field shows its placeholder. */
export const PartialEmptyValue: Story = {
  args: { value: '' },
};

/** Long content: a placeholder longer than the trigger width. */
export const LongContentPlaceholder: Story = {
  args: {
    value: '',
    placeholder: 'Pick the original release date for this recording',
  },
};

/** Right to left: the trigger in an Arabic document. */
export const RtlOverflow: Story = {
  args: { value: '2026-11-14' },
  decorators: [RtlFrame],
};
