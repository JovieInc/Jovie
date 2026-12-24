import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  createDashboardQueryClient,
  DASHBOARD_FIXTURE_PROFILE_ID,
  DashboardStoryProviders,
  withDashboardProviders,
} from '@/.storybook/dashboard-fixtures';
import { queryKeys } from '@/lib/queries';
import {
  createDemoBusyTasks,
  createDemoEightyOpenTasks,
  createDemoManyYours,
  createDemoTask,
  DEMO_PITCH_TASK,
  DEMO_YOURS,
} from '@/lib/tasks/fixtures/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { TasksPageClient } from './TasksPageClient';

const meta = {
  title: 'Features/Dashboard/Tasks/TasksPageClient',
  component: TasksPageClient,
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: ['loading', 'isLoading'],
    },
  },
  decorators: [withDashboardProviders],
} satisfies Meta<typeof TasksPageClient>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Seeds the task list cache so the page renders a made-up artist's desk. */
function withSeededTasks(tasks: readonly TaskView[]): Decorator {
  return function SeededTasks(StoryComponent) {
    const queryClient = createDashboardQueryClient();
    queryClient.setQueryData(
      queryKeys.tasks.list(DASHBOARD_FIXTURE_PROFILE_ID, { limit: 100 }),
      { tasks: [...tasks], nextCursor: null }
    );
    return (
      <DashboardStoryProviders queryClient={queryClient}>
        <div className='relative h-screen w-screen overflow-hidden bg-base'>
          <StoryComponent />
        </div>
      </DashboardStoryProviders>
    );
  };
}

const seededParameters = { layout: 'fullscreen' } as const;

/** One task: a single row under Yours. */
export const OneTask: Story = {
  parameters: seededParameters,
  decorators: [withSeededTasks([DEMO_PITCH_TASK])],
};

/** Eight tasks: exactly the Yours cap, no Show all. */
export const EightTasks: Story = {
  parameters: seededParameters,
  decorators: [withSeededTasks(createDemoManyYours(8))],
};

/** Sixty tasks: Yours stops at 8 with Show all. */
export const SixtyTasks: Story = {
  parameters: seededParameters,
  decorators: [withSeededTasks(createDemoManyYours(60))],
};

/** Busy desk: this week's work, old releases folded, 41 done. */
export const BusyWithOldReleases: Story = {
  parameters: seededParameters,
  decorators: [withSeededTasks(createDemoBusyTasks())],
};

/** Eighty open tasks, most of them launch work from old releases. */
export const EightyOpenAcrossOldReleases: Story = {
  parameters: seededParameters,
  decorators: [withSeededTasks(createDemoEightyOpenTasks())],
};

/** Long content: a very long title stays on one line. */
export const VeryLongTitle: Story = {
  parameters: seededParameters,
  decorators: [
    withSeededTasks([
      createDemoTask({
        id: 'long-title',
        title:
          'Confirm the Copenhagen set time with the promoter, the sound engineer, the lighting crew and the support act before the poster goes to print next week',
        releaseTitle: 'Night Ferry (Live)',
        releaseId: 'release-night-ferry-live',
        dueAt: new Date(),
      }),
      ...DEMO_YOURS.slice(1),
    ]),
  ],
};
