import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { IdentityCell } from './IdentityCell';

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
      className='w-56'
    >
      {children}
    </div>
  );
}

/**
 * Rendered states of the identity cell: a name far wider than the column and
 * the cell in a right-to-left table.
 */
const meta = {
  title: 'Design System/Data Grid/Cells/IdentityCell/States',
  component: IdentityCell,
  parameters: { layout: 'centered' },
  args: { name: 'Sasha Fan', secondary: 'sasha@example.com' },
} satisfies Meta<typeof IdentityCell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long content: a long name and descriptor in a narrow column. */
export const LongContentIdentity: Story = {
  args: {
    name: 'The Extremely Long Touring Collective of North Hollywood',
    secondary: 'an.unusually.long.contact.address@example.com',
  },
  render: args => (
    <Frame>
      <IdentityCell {...args} />
    </Frame>
  ),
};

/** Right to left: the cell in an Arabic table. */
export const RtlOverflow: Story = {
  render: args => (
    <Frame rtl>
      <IdentityCell {...args} />
    </Frame>
  ),
};
