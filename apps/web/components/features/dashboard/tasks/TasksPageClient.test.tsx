import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import type { TaskView } from '@/lib/tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const { mockTasksQuery, mockCreateTask } = vi.hoisted(() => ({
  mockTasksQuery: { tasks: [] as TaskView[], isLoading: false, isError: false },
  mockCreateTask: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/dashboard/tasks',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    message: vi.fn(),
    loading: vi.fn(),
    promise: vi.fn(),
    custom: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock('@/components/feedback', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  }),
}));

vi.mock('@/lib/chat/open-chat-with-prompt', () => ({
  openChatWithPrompt: vi.fn(),
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
    Consumer: () => null,
    displayName: 'DashboardDataContext',
  },
  useDashboardData: () => ({
    selectedProfile: {
      id: 'profile-1',
      display_name: 'Tim White',
      username: 'timwhite',
      username_normalized: 'timwhite',
    },
  }),
}));

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));
vi.mock('@/hooks/useBreakpoint', () => ({ useBreakpoint: () => true }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
vi.mock('@/components/organisms/table/utils/useViewMode', () => ({
  useViewMode: () => ({
    viewMode: 'list',
    setViewMode: vi.fn(),
    availableModes: ['board', 'list'],
    isHydrated: true,
  }),
}));

vi.mock('@/lib/queries/useReleaseEntityQuery', () => ({
  useReleaseEntityQuery: () => ({
    data: null,
    isError: false,
    isLoading: false,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/lib/queries/useTasksQuery', () => ({
  useTasksQuery: () => ({
    data: { tasks: mockTasksQuery.tasks, nextCursor: null },
    isLoading: mockTasksQuery.isLoading,
    isError: mockTasksQuery.isError,
    refetch: vi.fn(),
  }),
  useTaskBoardQuery: () => ({
    data: null,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useTaskQuery: () => ({ data: null }),
}));

vi.mock('@/lib/queries/useTaskMutations', () => ({
  useCreateTaskMutation: () => ({
    mutateAsync: mockCreateTask,
    isPending: false,
  }),
  useDeleteTaskMutation: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useUpdateTaskMutation: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useMoveTaskMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/components/molecules/drawer/EntitySidebarShell', () => ({
  EntitySidebarShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid='entity-sidebar-shell'>{children}</div>
  ),
}));

vi.mock('@/components/organisms/release-sidebar', () => ({
  ReleaseSidebar: () => null,
  TrackSidebar: () => null,
}));

const { TasksPageClient } = await import('./TasksPageClient');

function makeTask(id = 'task-1'): TaskView {
  return {
    id,
    taskNumber: 412,
    creatorProfileId: 'profile-1',
    title: `Task ${id}`,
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
    releaseId: null,
    releaseTitle: null,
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
  };
}

function renderTasksPage() {
  return render(
    <TooltipProvider>
      <HeaderActionsProvider>
        <TasksPageClient />
      </HeaderActionsProvider>
    </TooltipProvider>
  );
}

describe('TasksPageClient certificate', () => {
  it('opens the create-task header mode from the toolbar', async () => {
    mockTasksQuery.tasks = [makeTask()];
    const { container } = renderTasksPage();
    const user = userEvent.setup();

    const create = await screen.findByRole('button', { name: /new task/i });
    await user.click(create);

    expect(await screen.findByLabelText('New Task Name')).toBeInTheDocument();
    await expectNoA11yViolations(container, {
      rules: { 'heading-order': { enabled: false } },
    });
  });

  it('keeps the empty workspace axe-clean', async () => {
    mockTasksQuery.tasks = [];
    const { container } = renderTasksPage();

    expect(await screen.findByTestId('tasks-workspace')).toBeVisible();
    await expectNoA11yViolations(container, {
      rules: { 'heading-order': { enabled: false } },
    });
  });
});
