import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  createDemoTask,
  DEMO_PITCH_TASK,
  DEMO_TASKS_NOW,
  DEMO_TIDAL_TASK,
} from '@/lib/tasks/fixtures/task-sections';
import { TaskLineRow } from './TaskListRow';

const meta = {
  title: 'Features/Dashboard/Tasks/TaskLineRow',
  component: TaskLineRow,
  parameters: {
    layout: 'padded',
    jovie: { uncoveredProps: ['onOpen', 'actionSlot'] },
  },
  decorators: [
    function ListWidth(StoryComponent) {
      return (
        <div className='w-155 max-w-full'>
          <StoryComponent />
        </div>
      );
    },
  ],
  args: {
    task: DEMO_PITCH_TASK,
    variant: 'yours',
    onOpen: () => undefined,
    now: DEMO_TASKS_NOW,
  },
} satisfies Meta<typeof TaskLineRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Yours: circle, title, release, when. */
export const Yours: Story = {};

/** Selected: the row stays one line while its panel is open. */
export const Selected: Story = { args: { isSelected: true } };

/** Jovie is doing: a quiet dot and what Jovie is up to. */
export const JovieIsDoing: Story = {
  args: { task: DEMO_TIDAL_TASK, variant: 'jovie' },
};

/** Empty: nothing it belongs to and no due day, still one line. */
export const EmptyNoContextOrDay: Story = {
  args: {
    task: createDemoTask({ id: 'bare', title: 'Write a thank-you note' }),
  },
};

/** Long content: a very long title truncates instead of wrapping. */
export const LongTitle: Story = {
  args: {
    task: createDemoTask({
      id: 'long',
      title:
        'Confirm the Copenhagen set time with the promoter, the sound engineer, the lighting crew and the support act before the poster goes to print',
      releaseTitle: 'Night Ferry (Live)',
      dueAt: DEMO_TASKS_NOW,
    }),
  },
};

/** Done: muted, with the day it was finished. */
export const Done: Story = {
  args: {
    task: createDemoTask({
      id: 'done',
      title: 'Upload the stems',
      status: 'done',
      completedAt: DEMO_TASKS_NOW,
    }),
    variant: 'done',
  },
};
