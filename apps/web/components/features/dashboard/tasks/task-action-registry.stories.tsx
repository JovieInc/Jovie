import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import {
  buildTaskActionMenuItems,
  TASK_STATUS_OPTIONS,
} from './task-action-registry';

function TaskActionRegistry({
  status = 'todo',
  releaseId = 'release',
  dueAt = null,
  label = 'Task actions',
}: Readonly<{
  label?: string;
  releaseId?: string | null;
  dueAt?: Date | null;
  status?: (typeof TASK_STATUS_OPTIONS)[number][0];
}>) {
  const items = buildTaskActionMenuItems({
    task: {
      id: 'task',
      status,
      priority: 'medium',
      assigneeKind: 'human',
      dueAt,
      releaseId,
    },
    handlers: {
      onOpenRelease: fn(),
      onRequestDelete: fn(),
      onUpdateStatus: fn(),
      onUpdateAssignee: fn(),
      onUpdatePriority: fn(),
      onUpdateDue: fn(),
      onPickDate: fn(),
    },
  });
  return (
    <TableActionMenu trigger='custom' items={convertContextMenuItems(items)}>
      <button type='button'>{label}</button>
    </TableActionMenu>
  );
}
const meta = {
  title: 'Features/Dashboard/Actions/TaskActionRegistry',
  component: TaskActionRegistry,
  argTypes: {
    status: {
      control: 'select',
      options: TASK_STATUS_OPTIONS.map(([value]) => value),
    },
  },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof TaskActionRegistry>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Done: Story = { args: { status: 'done' } };

export const Empty: Story = { args: { releaseId: null, dueAt: null } };
export const Partial: Story = {
  args: { releaseId: null, dueAt: new Date(2031, 3, 7) },
};
export const LongContent: Story = {
  args: {
    label:
      'Check the final set list with the stage crew before tomorrow’s rehearsal',
  },
  decorators: [
    Story => (
      <div className='w-52'>
        <Story />
      </div>
    ),
  ],
};
export const RtlOverflow: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl' className='w-52'>
        <Story />
      </div>
    ),
  ],
};
