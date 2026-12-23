import '../../../../styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  createDashboardQueryClient,
  DASHBOARD_FIXTURE_PROFILE_ID,
  DashboardStoryProviders,
  withDashboardProviders,
} from '@/.storybook/dashboard-fixtures';
import { queryKeys } from '@/lib/queries';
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

const DAY_MS = 86_400_000;
const STORY_NOW = new Date();

function dueIn(days: number): Date {
  const due = new Date(STORY_NOW.getTime() + days * DAY_MS);
  due.setHours(12, 0, 0, 0);
  return due;
}

function storyTask(
  index: number,
  overrides: Partial<TaskView> & Pick<TaskView, 'title'>
): TaskView {
  return {
    id: `story-task-${index}`,
    taskNumber: index + 1,
    creatorProfileId: DASHBOARD_FIXTURE_PROFILE_ID,
    description: null,
    status: 'todo',
    priority: 'medium',
    assigneeKind: 'human',
    assigneeUserId: null,
    agentType: null,
    agentStatus: 'idle',
    agentInput: null,
    agentOutput: null,
    agentError: null,
    releaseId: null,
    releaseTitle: null,
    parentTaskId: null,
    category: null,
    dueAt: null,
    scheduledFor: null,
    startedAt: null,
    completedAt: null,
    position: index,
    sourceTemplateId: null,
    metadata: null,
    createdAt: STORY_NOW,
    updatedAt: STORY_NOW,
    ...overrides,
  };
}

const EIGHT_TASKS: TaskView[] = [
  storyTask(0, {
    title: 'Approve the pitch for First Frost',
    releaseId: 'release-first-frost',
    releaseTitle: 'First Frost',
    dueAt: dueIn(0),
    priority: 'urgent',
  }),
  storyTask(1, {
    title: 'Pick a cover for the live video',
    releaseId: 'release-night-ferry-live',
    releaseTitle: 'Night Ferry (Live)',
    dueAt: dueIn(1),
  }),
  storyTask(2, {
    title: 'Confirm the Copenhagen set time',
    category: 'show',
    dueAt: dueIn(2),
  }),
  storyTask(3, { title: 'Reply to Anouk about dates', category: 'audience' }),
  storyTask(4, {
    title: 'Finding Night Ferry on Tidal',
    assigneeKind: 'jovie',
    status: 'in_progress',
    agentStatus: 'queued',
    releaseTitle: 'Night Ferry',
  }),
  storyTask(5, {
    title: 'Clip for Slow Weather',
    assigneeKind: 'jovie',
    status: 'in_progress',
    agentStatus: 'drafting',
    releaseTitle: 'Slow Weather',
  }),
  storyTask(6, {
    title: 'Credits for Paper Satellites',
    assigneeKind: 'jovie',
    status: 'in_progress',
    agentStatus: 'awaiting_review',
    releaseTitle: 'Paper Satellites',
  }),
  storyTask(7, {
    title: 'Upload the master for Glass Coast',
    status: 'done',
    releaseTitle: 'Glass Coast',
    completedAt: STORY_NOW,
  }),
];

const RELEASES = ['First Frost', 'Slow Weather', 'Night Ferry', 'Orbit'];

const SIXTY_TASKS: TaskView[] = Array.from({ length: 60 }, (_, index) =>
  storyTask(index, {
    title: `${['Draft', 'Review', 'Schedule', 'Share'][index % 4]} ${
      ['the press note', 'the lyric video', 'playlist pitch', 'tour poster'][
        Math.floor(index / 4) % 4
      ]
    } ${index + 1}`,
    assigneeKind: index % 3 === 0 ? 'jovie' : 'human',
    status: index % 5 === 4 ? 'done' : index % 3 === 0 ? 'in_progress' : 'todo',
    agentStatus: index % 3 === 0 ? 'drafting' : 'idle',
    releaseTitle: RELEASES[index % RELEASES.length] ?? null,
    dueAt: index % 2 === 0 ? dueIn((index % 12) - 1) : null,
  })
);

const LONG_TITLE_TASKS: TaskView[] = [
  storyTask(0, {
    title:
      'Write the full press release for the summer single, update the artist bio everywhere it appears, and pitch the sync supervisor before the Friday deadline',
    releaseTitle: 'A Very Long Release Title That Keeps Going Past The Column',
    dueAt: dueIn(3),
  }),
  ...EIGHT_TASKS.slice(1, 4),
];

function withSeededTasks(tasks: TaskView[]): Decorator {
  return function SeededTasks(StoryComponent) {
    const queryClient = createDashboardQueryClient();
    queryClient.setQueryData(
      queryKeys.tasks.list(DASHBOARD_FIXTURE_PROFILE_ID, { limit: 100 }),
      { tasks, nextCursor: null }
    );
    for (const task of tasks) {
      queryClient.setQueryData(
        queryKeys.tasks.detail(task.id, DASHBOARD_FIXTURE_PROFILE_ID),
        task
      );
    }
    return (
      <DashboardStoryProviders queryClient={queryClient}>
        <div className='relative h-screen w-screen'>
          <StoryComponent />
        </div>
      </DashboardStoryProviders>
    );
  };
}

const SEEDED_PARAMETERS = { layout: 'fullscreen' } as const;

/** Empty: no tasks yet (the empty state is owned elsewhere). */
export const EmptyNoTasks: Story = {
  parameters: SEEDED_PARAMETERS,
  decorators: [withSeededTasks([])],
};

/** One open task of the artist's own. */
export const OneTask: Story = {
  parameters: SEEDED_PARAMETERS,
  decorators: [withSeededTasks(EIGHT_TASKS.slice(0, 1))],
};

/** Eight tasks across Yours, Jovie is doing and done. */
export const EightTasks: Story = {
  parameters: SEEDED_PARAMETERS,
  decorators: [withSeededTasks(EIGHT_TASKS)],
};

/** Sixty tasks: the list scrolls and the last row clears the bottom bar. */
export const SixtyTasks: Story = {
  parameters: SEEDED_PARAMETERS,
  decorators: [withSeededTasks(SIXTY_TASKS)],
};

/** Long content: a title and release name far wider than the row. */
export const LongContentTitle: Story = {
  parameters: SEEDED_PARAMETERS,
  decorators: [withSeededTasks(LONG_TITLE_TASKS)],
};
