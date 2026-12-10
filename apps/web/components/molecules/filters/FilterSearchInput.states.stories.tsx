import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useState } from 'react';
import { fn } from 'storybook/test';
import { FilterSearchInput } from './FilterSearchInput';

function ControlledSearch({
  initialValue,
  placeholder,
}: {
  readonly initialValue: string;
  readonly placeholder?: string;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <div className='w-56'>
      <FilterSearchInput
        value={value}
        onChange={setValue}
        onClear={() => setValue('')}
        placeholder={placeholder}
      />
    </div>
  );
}

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar' className='w-56'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the filter submenu search: a field without a chosen
 * filter, a query longer than the menu column, and the field in RTL.
 */
const meta = {
  title: 'Molecules/Filters/FilterSearchInput/States',
  component: FilterSearchInput,
  parameters: { layout: 'centered' },
  args: {
    value: '',
    onChange: fn(),
    onClear: fn(),
  },
} satisfies Meta<typeof FilterSearchInput>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: the caller has not named the field yet, so the default label shows. */
export const PartialDefaultLabel: Story = {
  render: () => <ControlledSearch initialValue='' />,
};

/** Long content: a query wider than the filter menu. */
export const LongContentQuery: Story = {
  render: () => (
    <ControlledSearch initialValue='ambient downtempo late night warehouse edits' />
  ),
};

/** Right to left: the search field in an Arabic filter menu. */
export const RtlOverflow: Story = {
  render: () => <ControlledSearch initialValue='البحث في الفلاتر' />,
  decorators: [RtlFrame],
};
