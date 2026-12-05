import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { TasksNavCount } from './TasksNavCount';

const meta = {
  title: 'Dashboard/Nav/TasksNavCount',
  component: TasksNavCount,
  args: { count: 4 },
} satisfies Meta<typeof TasksNavCount>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenTasks: Story = {};

export const None: Story = { args: { count: 0 } };
