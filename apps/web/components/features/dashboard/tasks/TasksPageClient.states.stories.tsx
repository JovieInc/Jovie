import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  DASHBOARD_FIXTURE_PROFILE_ID,
  DashboardStoryProviders,
} from '@/.storybook/dashboard-fixtures';
import { queryKeys } from '@/lib/queries';
import type { TaskListResult, TaskView } from '@/lib/tasks/types';
import { TasksPageClient } from './TasksPageClient';

type CacheMode = 'pending' | 'success' | 'error' | 'upgrade-required';

type TaskOverrides = Partial<TaskView>;

function task(overrides: TaskOverrides): TaskView {
  return {
    id: 'task-1',
    taskNumber: 412,
    creatorProfileId: DASHBOARD_FIXTURE_PROFILE_ID,
    title: 'Upload final master to distributor',
    description: null,
    status: 'todo',
    priority: 'high',
    assigneeKind: 'human',
    assigneeUserId: null,
    agentType: null,
    agentStatus: 'idle',
    agentInput: null,
    agentOutput: null,
    agentError: null,
    dueAt: null,
    releaseId: 'release-1',
    releaseTitle: 'Midnight Drive',
    parentTaskId: null,
    category: 'distribution',
    scheduledFor: null,
    startedAt: null,
    completedAt: null,
    position: 0,
    sourceTemplateId: null,
    metadata: null,
    createdAt: new Date('2026-04-01T00:00:00.000Z'),
    updatedAt: new Date('2026-04-01T00:00:00.000Z'),
    ...overrides,
  };
}

function upgradeRequiredError(): Error {
  const error = new Error('Tasks workspace requires a Pro plan');
  error.name = 'TasksUpgradeRequiredError';
  return error;
}

/**
 * The page reads its tasks from the react-query cache, so each state seeds the
 * same list key the mounted page asks for (`limit: 100`, filters all unset).
 */
function TasksPageStatesDemo({
  tasks,
  mode,
}: Readonly<{ tasks: TaskView[]; mode: CacheMode }>) {
  const queryClient = useMemo(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: Infinity,
          refetchOnWindowFocus: false,
        },
        mutations: { retry: false },
      },
    });
    const key = queryKeys.tasks.list(DASHBOARD_FIXTURE_PROFILE_ID, {
      limit: 100,
    });

    if (mode === 'pending') {
      client.getQueryCache().build(client, { queryKey: key });
      return client;
    }

    client.setQueryData<TaskListResult>(key, { tasks, nextCursor: null });

    if (mode !== 'success') {
      client
        .getQueryCache()
        .find({ queryKey: key })
        ?.setState({
          status: 'error',
          error:
            mode === 'upgrade-required'
              ? upgradeRequiredError()
              : new Error('Failed to load tasks'),
        });
    }

    return client;
  }, [tasks, mode]);

  return (
    <DashboardStoryProviders queryClient={queryClient}>
      <TasksPageClient />
    </DashboardStoryProviders>
  );
}

const sampleTasks: TaskView[] = [
  task({ id: 'task-1' }),
  task({
    id: 'task-2',
    taskNumber: 413,
    title: 'Approve pitch to editorial playlist curators',
    status: 'in_progress',
    priority: 'medium',
    category: 'promotion',
    dueAt: new Date('2026-12-12T00:00:00.000Z'),
  }),
  task({
    id: 'task-3',
    taskNumber: 414,
    title: 'Confirm split sheets',
    status: 'done',
    priority: 'low',
    completedAt: new Date('2026-12-02T00:00:00.000Z'),
    releaseId: null,
    releaseTitle: null,
  }),
];

const meta = {
  title: 'Features/Dashboard/Tasks/TasksPageClient/States',
  component: TasksPageStatesDemo,
  parameters: { layout: 'fullscreen' },
  args: { tasks: sampleTasks, mode: 'success' },
} satisfies Meta<typeof TasksPageStatesDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the task list query exists but has not filled. */
export const LoadingFirstRead: Story = { args: { mode: 'pending' } };

/** Empty: the workspace loaded with no tasks. */
export const EmptyNoTasks: Story = { args: { tasks: [], mode: 'success' } };

/** Error: the last read failed. */
export const ErrorReadFailed: Story = { args: { mode: 'error' } };

/** Partial: a task with no description, due date or release. */
export const PartialBareTask: Story = {
  args: {
    tasks: [
      task({
        id: 'task-bare',
        title: 'Set up the artist payout account',
        priority: 'low',
        releaseId: null,
        releaseTitle: null,
        description: null,
      }),
    ],
  },
};

/** Long content: titles past the row width wrap without clipping. */
export const LongContentTitles: Story = {
  args: {
    tasks: sampleTasks.map(item => ({
      ...item,
      title: `${item.title} — including every regional delivery note, licensing split, and campaign metadata field the distributor asks for`,
    })),
  },
};

/** Offline: the read never reached the network. */
export const OfflineReadFailed: Story = {
  args: { mode: 'error', tasks: [] },
};

/** Permission denied: a free workspace sees the upgrade interstitial. */
export const PermissionDeniedUpgrade: Story = {
  args: { tasks: [], mode: 'upgrade-required' },
};

/** Rtl: the workspace mirrors under a right-to-left document. */
export const RtlWorkspace: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
