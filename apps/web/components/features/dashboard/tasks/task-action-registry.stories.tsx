import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TaskRowActionMenu } from './TaskRowActionMenu';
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
    <div className='flex w-52' dir='auto'>
      {label}
      <TaskRowActionMenu items={items} />
    </div>
  );
}
const meta = {
  title: 'Features/Dashboard/Actions/TaskActionRegistry',
  component: TaskActionRegistry,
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
    label: 'Check the final set list with the stage crew before rehearsal',
  },
};
export const RtlOverflow: Story = {
  args: { label: 'مراجعة مخطط الإضاءة والمسرح مع الفريق قبل التدريب' },
};
