import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import { Combobox } from './Combobox';
import type { ComboboxOption } from './types';

const options: ComboboxOption[] = [
  { id: 'one', name: 'First Artist' },
  { id: 'two', name: 'Second Artist' },
];

function Frame({
  children,
  rtl = false,
}: {
  readonly children: ReactNode;
  readonly rtl?: boolean;
}) {
  return (
    <div
      dir={rtl ? 'rtl' : undefined}
      lang={rtl ? 'ar' : undefined}
      className='w-96 bg-base p-6'
    >
      {children}
    </div>
  );
}

/**
 * Rendered states of the artist combobox: no options, a provider error, names
 * past the row width, a pending request, a disabled claim, and RTL.
 */
const meta: Meta<typeof Combobox> = {
  title: 'Organisms/Combobox/Combobox/States',
  component: Combobox,
  parameters: { layout: 'centered' },
  args: {
    options,
    value: null,
    onChange: fn(),
    onInputChange: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof Combobox>;

/** Empty: the provider returned no artists to choose from. */
export const EmptyNoArtists: Story = {
  args: { options: [] },
  render: args => (
    <Frame>
      <Combobox {...args} />
    </Frame>
  ),
};

/** Error: the provider rejected the search. */
export const ErrorSearchFailed: Story = {
  args: { error: 'Artist search is unavailable right now.' },
  render: args => (
    <Frame>
      <Combobox {...args} />
    </Frame>
  ),
};

/** Long content: artist names wider than the combobox. */
export const LongContentArtistNames: Story = {
  args: {
    options: [
      {
        id: 'long',
        name: 'The Extremely Long Touring Collective of North Hollywood',
      },
    ],
  },
  render: args => (
    <Frame>
      <Combobox {...args} />
    </Frame>
  ),
};

/** Offline: the search request is still pending. */
export const OfflinePendingRequest: Story = {
  args: { isLoading: true },
  render: args => (
    <Frame>
      <Combobox {...args} />
    </Frame>
  ),
};

/** Permission denied: the artist cannot be claimed from this surface. */
export const PermissionDeniedDisabled: Story = {
  args: { disabled: true },
  render: args => (
    <Frame>
      <Combobox {...args} />
    </Frame>
  ),
};

/** Right to left: the combobox in an Arabic document. */
export const RtlOverflow: Story = {
  render: args => (
    <Frame rtl>
      <Combobox {...args} />
    </Frame>
  ),
};
