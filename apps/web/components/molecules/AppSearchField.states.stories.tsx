import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useState } from 'react';
import { fn } from 'storybook/test';
import { AppSearchField, type AppSearchFieldProps } from './AppSearchField';

function ControlledSearch(args: AppSearchFieldProps) {
  const [value, setValue] = useState(args.value);
  return (
    <div className='w-full max-w-2xl p-4'>
      <AppSearchField
        {...args}
        value={value}
        onChange={nextValue => {
          setValue(nextValue);
          args.onChange(nextValue);
        }}
      />
    </div>
  );
}

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar' className='w-full max-w-2xl'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the app search pill: a field with no clear affordance,
 * a query far past the column width, and the pill in a right-to-left layout.
 */
const meta = {
  title: 'Molecules/AppSearchField/States',
  component: AppSearchField,
  parameters: { layout: 'fullscreen' },
  args: {
    value: '',
    onChange: fn(),
    ariaLabel: 'Search library',
  },
  render: args => <ControlledSearch {...args} />,
} satisfies Meta<typeof AppSearchField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: a value with the clear affordance turned off. */
export const PartialWithoutClear: Story = {
  args: {
    value: 'Midnight Drive',
    showClearButton: false,
  },
};

/** Long content: a query much wider than the pill. */
export const LongContentQuery: Story = {
  args: {
    value:
      'deluxe anniversary reissue remastered live from the warehouse sessions',
  },
};

/** Right to left: the search pill in an Arabic document. */
export const RtlOverflow: Story = {
  args: {
    value: 'البحث في المكتبة عن أغنية',
  },
  decorators: [RtlFrame],
};
