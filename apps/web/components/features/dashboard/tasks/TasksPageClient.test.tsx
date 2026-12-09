import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import type { TaskListResult, TaskView } from '@/lib/tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const { mockGetTasks } = vi.hoisted(() => ({
  mockGetTasks: vi.fn(
    async (): Promise<TaskListResult> => ({ tasks: [], nextCursor: null })
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/dashboard/tasks',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/feedback', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  }),
}));

vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  getTasks: mockGetTasks,
  getTask: vi.fn(async () => null),
  getTaskBoard: vi.fn(async () => ({ columns: [], totalCount: 0 })),
  getTaskStats: vi.fn(async () => ({})),
  createTask: vi.fn(async () => ({ ok: true })),
  deleteTask: vi.fn(async () => ({ ok: true })),
  updateTask: vi.fn(async () => ({ ok: true })),
  moveTask: vi.fn(async () => ({ ok: true })),
}));

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));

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

const { TasksPageClient } = await import('./TasksPageClient');

function makeTask(id: string): TaskView {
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
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <NuqsTestingAdapter hasMemory>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <HeaderActionsProvider>
            <TasksPageClient />
          </HeaderActionsProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

describe('TasksPageClient certificate', () => {
  it('lists the workspace tasks and stays axe-clean', async () => {
    mockGetTasks.mockResolvedValue({
      tasks: [makeTask('1'), makeTask('2')],
      nextCursor: null,
    });
    const { container } = renderTasksPage();

    expect(await screen.findByText('Task 1')).toBeInTheDocument();
    expect(screen.getByText('Task 2')).toBeInTheDocument();
    await expectNoA11yViolations(container, {
      rules: { 'heading-order': { enabled: false } },
    });
  });

  it('opens the task composer from the toolbar', async () => {
    mockGetTasks.mockResolvedValue({
      tasks: [makeTask('1')],
      nextCursor: null,
    });
    renderTasksPage();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /new task/i }));

    expect(await screen.findByLabelText('New Task Name')).toBeInTheDocument();
  });
});
