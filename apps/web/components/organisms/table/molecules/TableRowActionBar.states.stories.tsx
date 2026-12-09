import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { TableRowActionBar } from './TableRowActionBar';

const actions = [
  {
    id: 'edit',
    label: 'Edit',
    icon: Pencil,
    priority: 10,
    onClick: () => undefined,
  },
  {
    id: 'copy',
    label: 'Copy',
    icon: Copy,
    priority: 20,
    onClick: () => undefined,
  },
  {
    id: 'delete',
    label: 'Delete',
    icon: Trash2,
    variant: 'destructive' as const,
    onClick: () => undefined,
  },
];

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the row action strip: no actions, one action, actions
 * the viewer may not take, and the strip in a right-to-left table.
 */
const meta: Meta<typeof TableRowActionBar> = {
  title: 'Organisms/Table/TableRowActionBar/States',
  component: TableRowActionBar,
  parameters: { layout: 'centered' },
  args: { actions },
};

export default meta;
type Story = StoryObj<typeof TableRowActionBar>;

/** Empty: the row offers no actions, so the strip renders nothing. */
export const EmptyNoActions: Story = {
  args: { actions: [] },
};

/** Partial: a single primary action with no overflow. */
export const PartialSingleAction: Story = {
  args: { actions: [actions[0]] },
};

/** Permission denied: the actions exist but the viewer cannot take them. */
export const PermissionDeniedDisabled: Story = {
  args: {
    actions: actions.map(action => ({ ...action, disabled: true })),
  },
};

/** Right to left: the strip in an Arabic table. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
