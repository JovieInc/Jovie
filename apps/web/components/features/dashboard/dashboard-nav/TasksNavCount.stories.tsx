import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { withTasksCount } from './TasksNavCount';

// TasksNavCount reads the live task stats; the story documents the
// badge-attaching helper with the Tasks row it decorates.
function Preview() {
  const item = withTasksCount({
    id: 'tasks',
    name: 'Tasks',
    href: '/app/tasks',
  } as never);
  return <div className='text-xs'>{item.name}</div>;
}

const meta = {
  title: 'Dashboard/Nav/TasksNavCount',
  component: Preview,
} satisfies Meta<typeof Preview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TasksRow: Story = {};
