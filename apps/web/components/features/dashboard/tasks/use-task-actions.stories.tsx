import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  TaskAssigneeLeadingVisual,
  TaskPriorityLeadingVisual,
} from './use-task-actions';

const meta = {
  title: 'Features/Dashboard/Tasks/TaskMetaLeadingVisuals',
  component: TaskPriorityLeadingVisual,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof TaskPriorityLeadingVisual>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { priority: 'high' } };

export const Empty: Story = { args: { priority: 'none' } };

export const Partial: StoryObj = {
  render: () => <TaskAssigneeLeadingVisual assigneeKind='jovie' />,
};
