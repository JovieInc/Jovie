import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  createDemoTask,
  DEMO_PITCH_TASK,
} from '@/lib/tasks/fixtures/task-sections';
import { TaskActivity } from './TaskActivity';

const meta = {
  title: 'Features/Dashboard/Tasks/TaskActivity',
  component: TaskActivity,
  parameters: { layout: 'padded' },
  decorators: [
    Story => (
      <div className='w-96'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TaskActivity>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Jovie has a draft waiting: Jovie's step, then when it was added. */
export const AwaitingReview: Story = { args: { task: DEMO_PITCH_TASK } };

/** A finished task: done, started and added, newest first. */
export const Done: Story = {
  args: {
    task: createDemoTask({
      id: 'done',
      title: 'Send the stems',
      status: 'done',
      startedAt: new Date('2027-01-05T12:00:00.000Z'),
      completedAt: new Date('2027-01-09T12:00:00.000Z'),
    }),
  },
};
