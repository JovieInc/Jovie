import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queries';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';
import { ReleaseTaskChecklist } from './ReleaseTaskChecklist';

const releaseId = 'storybook-release';

const tasks: ReleaseTaskView[] = [
  {
    id: 'task-pitch',
    releaseId,
    creatorProfileId: 'storybook-profile',
    templateItemId: 'template-pitch',
    title: 'Pitch playlist editors',
    description: null,
    explainerText: null,
    learnMoreUrl: null,
    videoUrl: null,
    category: 'Marketing',
    status: 'todo',
    priority: 'high',
    position: 1,
    assigneeType: 'human',
    assigneeUserId: null,
    aiWorkflowId: null,
    dueDaysOffset: 3,
    dueDate: new Date('2026-09-01T00:00:00.000Z'),
    completedAt: null,
    metadata: null,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    updatedAt: new Date('2026-08-01T00:00:00.000Z'),
  },
  {
    id: 'task-fans',
    releaseId,
    creatorProfileId: 'storybook-profile',
    templateItemId: 'template-fans',
    title: 'Notify your core fans',
    description: null,
    explainerText: null,
    learnMoreUrl: null,
    videoUrl: null,
    category: 'Fan engagement',
    status: 'done',
    priority: 'medium',
    position: 2,
    assigneeType: 'human',
    assigneeUserId: null,
    aiWorkflowId: null,
    dueDaysOffset: 5,
    dueDate: new Date('2026-09-03T00:00:00.000Z'),
    completedAt: new Date('2026-08-20T00:00:00.000Z'),
    metadata: null,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    updatedAt: new Date('2026-08-20T00:00:00.000Z'),
  },
];

const oldReleaseId = 'storybook-old-release';

// A catalog single from years ago whose launch dates are long past.
const oldReleaseTasks: ReleaseTaskView[] = tasks.map((task, index) => ({
  ...task,
  id: `${task.id}-old`,
  releaseId: oldReleaseId,
  status: 'todo',
  completedAt: null,
  dueDate: new Date(Date.UTC(2014, 4, 1 + index)),
  createdAt: new Date('2026-08-01T00:00:00.000Z'),
  updatedAt: new Date('2026-08-01T00:00:00.000Z'),
}));

function createStoryQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
  client.setQueryData(queryKeys.releaseTasks.byRelease(releaseId), tasks);
  client.setQueryData(
    queryKeys.releaseTasks.byRelease(oldReleaseId),
    oldReleaseTasks
  );
  client.setQueryData(['release-catalog', 'v1'], []);
  client.setQueryData(['release-skill-clusters', 'v1'], []);
  const queryKey = queryKeys.releaseTasks.byRelease('restricted-release');
  client.setQueryDefaults(queryKey, { retryOnMount: false });
  const denied = client.getQueryCache().build(client, { queryKey });
  denied.setState({
    status: 'error',
    error: Object.assign(new Error('Permission denied'), { status: 403 }),
    fetchStatus: 'idle',
  });
  return client;
}

const meta = {
  title: 'Dashboard/ReleaseTasks/ReleaseTaskChecklist',
  component: ReleaseTaskChecklist,
  parameters: {
    layout: 'padded',
  },
  decorators: [
    Story => (
      <QueryClientProvider client={createStoryQueryClient()}>
        <div className='max-w-xl'>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
  args: {
    releaseId,
    variant: 'full',
    releaseDate: '2026-09-15',
  },
} satisfies Meta<typeof ReleaseTaskChecklist>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Full: Story = {};

export const Compact: Story = {
  args: {
    variant: 'compact',
    onNavigateToFullPage: () => {},
  },
};

/** Years-old launch dates never read as overdue. */
export const OldRelease: Story = {
  args: {
    releaseId: oldReleaseId,
    releaseDate: '2014-05-12',
  },
};

export const PermissionDenied: Story = {
  args: { releaseId: 'restricted-release' },
};
