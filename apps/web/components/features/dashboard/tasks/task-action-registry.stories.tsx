import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { createDemoTask } from '@/lib/tasks/fixtures/task-sections';
import { TaskRowActionMenu } from './TaskRowActionMenu';
import { buildTaskActionMenuItems } from './task-action-registry';

function itemsFor(review: boolean) {
  return buildTaskActionMenuItems({
    task: createDemoTask({
      id: 'poster',
      title: 'Pick a photo for the poster',
      agentStatus: review ? 'awaiting_review' : 'idle',
    }),
    surface: 'overflow',
    canGeneratePitch: false,
    handlers: {
      onOpenTask: fn(),
      onGeneratePitch: fn(),
      onOpenRelease: fn(),
      onRequestDelete: fn(),
      onUpdateStatus: fn(),
      onUpdatePriority: fn(),
      onUpdateAssignee: fn(),
    },
    visuals: {
      openTask: null,
      openRelease: null,
      generatePitch: null,
      deleteTask: null,
      status: () => null,
      priority: () => null,
      assignee: () => null,
    },
  });
}
const meta = {
  title: 'Features/Dashboard/Tasks/Task Actions',
  component: TaskRowActionMenu,
  parameters: { layout: 'centered' },
  args: { items: itemsFor(false) },
} satisfies Meta<typeof TaskRowActionMenu>;
export default meta;
type Story = StoryObj<typeof meta>;
export const MarkDone: Story = {};
export const AwaitingApproval: Story = { args: { items: itemsFor(true) } };
