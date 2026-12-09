import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import {
  createDashboardQueryClient,
  DASHBOARD_FIXTURE_PROFILE_ID,
  DashboardStoryProviders,
  withDashboardProviders,
} from '@/.storybook/dashboard-fixtures';
import { queryKeys } from '@/lib/queries/keys';
import type { TaskListResult, TaskStatus, TaskView } from '@/lib/tasks/types';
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

const keyboardStatuses = ['backlog', 'todo', 'in_progress', 'done'] as const;
const taskDate = new Date('2026-01-01T12:00:00Z');
const keyboardTasks: TaskView[] = Array.from({ length: 200 }, (_, index) => ({
  id: `filter-proof-${index + 1}`,
  taskNumber: index + 1,
  creatorProfileId: DASHBOARD_FIXTURE_PROFILE_ID,
  title: `Filter proof task ${index + 1}`,
  description: null,
  status: keyboardStatuses[index % keyboardStatuses.length],
  priority: 'none',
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
  createdAt: taskDate,
  updatedAt: taskDate,
}));

function KeyboardStatusFixture() {
  const [client] = useState(() => {
    const queryClient = createDashboardQueryClient();
    const statuses: (TaskStatus | undefined)[] = [
      undefined,
      ...keyboardStatuses,
      'cancelled',
    ];
    for (const status of statuses) {
      const filters = status ? { limit: 100, status } : { limit: 100 };
      const tasks = status
        ? keyboardTasks.filter(task => task.status === status)
        : keyboardTasks.slice(0, 100);
      queryClient.setQueryData<TaskListResult>(
        queryKeys.tasks.list(DASHBOARD_FIXTURE_PROFILE_ID, filters),
        { tasks, nextCursor: null }
      );
    }
    return queryClient;
  });

  return (
    <DashboardStoryProviders queryClient={client}>
      <TasksPageClient />
    </DashboardStoryProviders>
  );
}

export const KeyboardStatusFilter: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <KeyboardStatusFixture />,
};
