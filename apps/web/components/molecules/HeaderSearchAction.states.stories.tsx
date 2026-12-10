import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useState } from 'react';
import { fn } from 'storybook/test';
import { HeaderSearchAction } from './HeaderSearchAction';

function ControlledHeaderSearch({
  initialValue,
  alwaysOpen = false,
  placeholder,
}: {
  readonly initialValue: string;
  readonly alwaysOpen?: boolean;
  readonly placeholder?: string;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <div className='flex min-h-10 w-full max-w-md items-center bg-base px-2'>
      <HeaderSearchAction
        searchValue={value}
        onSearchValueChange={setValue}
        placeholder={placeholder ?? 'Search releases...'}
        ariaLabel='Search releases'
        submitAriaLabel='Open search'
        alwaysOpen={alwaysOpen}
      />
    </div>
  );
}

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the shell header search: an empty open field, a field
 * without the clear action, a query wider than the header, and RTL.
 */
const meta = {
  title: 'Molecules/HeaderSearchAction/States',
  component: HeaderSearchAction,
  parameters: { layout: 'centered' },
  args: {
    searchValue: '',
    onSearchValueChange: fn(),
    placeholder: 'Search releases...',
    ariaLabel: 'Search releases',
    submitAriaLabel: 'Open search',
  },
} satisfies Meta<typeof HeaderSearchAction>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the search is open with no query. */
export const EmptyOpenField: Story = {
  render: () => <ControlledHeaderSearch initialValue='' alwaysOpen />,
};

/** Partial: no clear action is wired, so the field only closes. */
export const PartialWithoutClearAction: Story = {
  render: () => <ControlledHeaderSearch initialValue='midnight' />,
};

/** Long content: a query wider than the header field. */
export const LongContentQuery: Story = {
  render: () => (
    <ControlledHeaderSearch initialValue='midnight drive deluxe anniversary reissue' />
  ),
};

/** Right to left: the header search in an Arabic shell. */
export const RtlOverflow: Story = {
  render: () => <ControlledHeaderSearch initialValue='البحث في الإصدارات' />,
  decorators: [RtlFrame],
};
