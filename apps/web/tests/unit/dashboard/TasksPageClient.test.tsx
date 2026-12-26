import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QueryProvider,
  resetBrowserQueryClientForTests,
} from '@/components/providers/QueryProvider';
import { APP_ROUTES } from '@/constants/routes';
import { TASK_BOARD_STATUSES } from '@/lib/tasks/task-board';
import type { TaskBoardResult, TaskStatus, TaskView } from '@/lib/tasks/types';
import {
  mockHelperTask,
  mockJovieTask,
  mockPitchTask,
  mockTask,
  mockTaskTwo,
} from './tasks-page-client-fixtures';
import {
  created,
  existingTasks,
  getRenderedTaskIds,
  getRowMenuItems,
  openTask,
  queryTaskRow,
  ShellIndexHarness,
  submitDraft,
} from './tasks-shell-index-harness';

const {
  mockRouterPush,
  mockRegisterRightPanel,
  mockUseAppFlag,
  mockUseReleaseEntityQuery,
  mockUseTaskBoardQuery,
  mockUseTasksQuery,
  mockEntitySidebarShell,
  mockOpenChatWithPrompt,
  mockToastError,
  editorTestState,
} = vi.hoisted(() => ({
  mockRouterPush: vi.fn(),
  mockRegisterRightPanel: vi.fn(),
  mockUseAppFlag: vi.fn(),
  mockUseReleaseEntityQuery: vi.fn(),
  mockUseTaskBoardQuery: vi.fn(),
  mockUseTasksQuery: vi.fn(),
  mockEntitySidebarShell: vi.fn(),
  mockOpenChatWithPrompt: vi.fn(),
  mockToastError: vi.fn(),
  editorTestState: { real: false },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
  }),
}));

vi.mock('@/lib/chat/open-chat-with-prompt', () => ({
  openChatWithPrompt: mockOpenChatWithPrompt,
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: mockToastError,
    info: vi.fn(),
    warning: vi.fn(),
    message: vi.fn(),
    loading: vi.fn(),
    promise: vi.fn(),
    custom: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock('@/components/organisms/RichTextEditor', async () => {
  const actual = await vi.importActual<
    typeof import('@/components/organisms/RichTextEditor')
  >('@/components/organisms/RichTextEditor');
  const { MockRichTextEditor: MockEditor } = await import(
    './tasks-page-client-mocks'
  );
  return {
    RichTextEditor: React.forwardRef<
      import('@/components/organisms/RichTextEditor').RichTextEditorHandle,
      React.ComponentProps<typeof actual.RichTextEditor>
    >(function TestRichTextEditor(props, ref) {
      return editorTestState.real ? (
        <actual.RichTextEditor {...props} ref={ref} />
      ) : (
        <MockEditor {...props} ref={ref} />
      );
    }),
  };
});

vi.mock('@jovie/ui', async () => {
  const actual = await vi.importActual<typeof import('@jovie/ui')>('@jovie/ui');

  return {
    ...actual,
    DropdownMenu: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    DropdownMenuContent: ({
      children,
      className,
      onCloseAutoFocus: _onCloseAutoFocus,
      sideOffset: _sideOffset,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & {
      className?: string;
      onCloseAutoFocus?: unknown;
      sideOffset?: unknown;
    }) => (
      <div role='menu' className={className} {...props}>
        {children}
      </div>
    ),
    DropdownMenuSub: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    DropdownMenuSubTrigger: ({
      children,
      className,
      inset: _inset,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      className?: string;
      inset?: unknown;
    }) => (
      <button type='button' className={className} {...props}>
        {children}
      </button>
    ),
    DropdownMenuSubContent: ({
      children,
      className,
      sideOffset: _sideOffset,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & {
      className?: string;
      sideOffset?: unknown;
    }) => (
      <div role='menu' className={className} {...props}>
        {children}
      </div>
    ),
    DropdownMenuSeparator: (props: React.HTMLAttributes<HTMLHRElement>) => (
      <hr {...props} />
    ),
    DropdownMenuItem: ({
      children,
      className,
      onSelect,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      className?: string;
      onSelect?: () => void;
    }) => (
      <button type='button' className={className} onClick={onSelect} {...props}>
        {children}
      </button>
    ),
    TooltipShortcut: ({ children }: { children: React.ReactNode }) => children,
  };
});

const { mockCreateTask, mockUseCreate } = vi.hoisted(() => ({
  mockCreateTask: vi.fn(),
  mockUseCreate: vi.fn(),
}));
vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  createTask: mockCreateTask,
}));
const mockDeleteTask = vi.fn();
const mockUpdateTask = vi.fn();
const mockUpdateTaskAsync = vi.fn();
const mockMoveTask = vi.fn();
let mockIsXlUp = true;
let mockIs2xlUp = true;
let mockOpenCount: number | undefined;
let mockWaitingCount: number | undefined;
let mockTasksData: TaskView[] = [mockTask, mockTaskTwo];
let mockListQueryData: TaskView[] | undefined | null = null;
let mockListQueryIsLoading = false;
let mockListQueryIsError = false;
let mockBoardQueryIsLoading = false;
let mockBoardQueryIsError = false;
let mockViewMode: 'board' | 'list' = 'list';
let mockViewModeHydrated = true;
let mockReleaseEntityData: {
  readonly id: string;
  readonly title: string;
} | null = null;
let mockReleaseEntityIsError = false;
let mockReleaseEntityIsLoading = false;
const mockUnifiedTable = vi.fn();
const mockSetViewMode = vi.fn((viewMode: 'board' | 'list') => {
  mockViewMode = viewMode;
});
const mockRefetchTasks = vi.fn();
const mockRefetchRelease = vi.fn();
const mockRefetchTaskBoard = vi.fn();

function createMockTaskBoardResult(
  tasks: ReadonlyArray<TaskView>
): TaskBoardResult {
  return {
    columns: TASK_BOARD_STATUSES.map(status => {
      const columnTasks = tasks.filter(task => task.status === status);
      return {
        status,
        tasks: columnTasks,
        totalCount: columnTasks.length,
        nextCursor: null,
      };
    }),
    totalCount: tasks.length,
  };
}

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
    Consumer: () => null,
    displayName: 'DashboardDataContext',
  },
  useDashboardData: () => ({
    inboxNavigation: { pendingCount: mockWaitingCount },
    selectedProfile: {
      id: 'profile-1',
      display_name: 'Tim White',
      username: 'timwhite',
      username_normalized: 'timwhite',
    },
  }),
}));

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: mockRegisterRightPanel,
}));

vi.mock('@/lib/flags/client', () => ({
  useAppFlag: mockUseAppFlag,
}));

vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpoint: (breakpoint: string) => {
    if (breakpoint === '2xl') {
      return mockIs2xlUp;
    }

    if (breakpoint === 'lg' || breakpoint === 'xl') {
      return mockIsXlUp;
    }

    return false;
  },
}));

vi.mock('@/components/organisms/table/utils/useViewMode', () => ({
  useViewMode: () => ({
    viewMode: mockViewMode,
    setViewMode: mockSetViewMode,
    availableModes: ['board', 'list'],
    isHydrated: mockViewModeHydrated,
  }),
}));

vi.mock('@/lib/queries/useReleaseEntityQuery', () => ({
  useReleaseEntityQuery: (profileId: string, releaseId: string) => {
    mockUseReleaseEntityQuery(profileId, releaseId);

    return {
      data: releaseId ? mockReleaseEntityData : null,
      isError: mockReleaseEntityIsError,
      isLoading: mockReleaseEntityIsLoading,
      refetch: mockRefetchRelease,
    };
  },
}));

vi.mock('@/components/molecules/drawer/EntitySidebarShell', () => ({
  EntitySidebarShell: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
  }) => {
    mockEntitySidebarShell(props);
    return <div data-testid={props['data-testid']}>{children}</div>;
  },
}));

vi.mock('@/lib/queries/useTasksQuery', () => ({
  useTaskStatsQuery: () => ({
    data:
      mockOpenCount === undefined
        ? undefined
        : { activeTodoCount: mockOpenCount },
  }),
  useTasksQuery: (
    profileId: string | undefined,
    filters: unknown,
    options: unknown
  ) => {
    mockUseTasksQuery(profileId, filters, options);

    return {
      data:
        mockListQueryData === null
          ? { tasks: mockTasksData }
          : mockListQueryData
            ? { tasks: mockListQueryData }
            : undefined,
      isLoading: mockListQueryIsLoading,
      isError: mockListQueryIsError,
      refetch: mockRefetchTasks,
    };
  },
  useTaskBoardQuery: (
    profileId: string | undefined,
    filters: unknown,
    options: unknown
  ) => {
    mockUseTaskBoardQuery(profileId, filters, options);

    return {
      data: createMockTaskBoardResult(mockTasksData as TaskView[]),
      isLoading: mockBoardQueryIsLoading,
      isError: mockBoardQueryIsError,
      refetch: mockRefetchTaskBoard,
    };
  },
  useTaskQuery: (taskId: string | null) => ({
    data: mockTasksData.find(task => task.id === taskId),
  }),
}));

vi.mock('@/lib/queries/useTaskMutations', () => ({
  useCreateTaskMutation: mockUseCreate,
  useDeleteTaskMutation: () => ({
    mutate: mockDeleteTask,
    mutateAsync: mockDeleteTask,
    isPending: false,
  }),
  useUpdateTaskMutation: () => ({
    mutate: mockUpdateTask,
    mutateAsync: mockUpdateTaskAsync,
    isPending: false,
  }),
  useMoveTaskMutation: () => ({
    mutate: mockMoveTask,
    isPending: false,
  }),
}));

vi.mock('@/components/features/dashboard/tasks/TaskBoard', () => ({
  TaskBoard: ({
    board,
    onOpenTask,
    onMoveTask,
    showAssigneeChip = true,
  }: {
    readonly board?: TaskBoardResult;
    readonly onOpenTask: (task: TaskView) => void;
    readonly onMoveTask: (input: {
      readonly taskId: string;
      readonly toStatus: TaskStatus;
    }) => void;
    readonly showAssigneeChip?: boolean;
  }) => (
    <div
      data-testid='tasks-board'
      data-show-assignee-chip={String(showAssigneeChip)}
    >
      {board?.columns.flatMap(column =>
        column.tasks.map(task => (
          <button
            key={task.id}
            type='button'
            data-testid={`mock-board-card-${task.id}`}
            onClick={() => onOpenTask(task)}
          >
            {task.title}
          </button>
        ))
      )}
      <button
        type='button'
        onClick={() => onMoveTask({ taskId: 'task-2', toStatus: 'done' })}
      >
        Move board task
      </button>
    </div>
  ),
}));

vi.mock(
  '@/components/features/dashboard/atoms/DashboardHeaderActionButton',
  () => ({
    DashboardHeaderActionButton: ({
      ariaLabel,
      onClick,
      label,
    }: {
      ariaLabel: string;
      onClick?: () => void;
      label?: React.ReactNode;
    }) => (
      <button type='button' aria-label={ariaLabel} onClick={onClick}>
        {label}
      </button>
    ),
  })
);

vi.mock('@/components/organisms/PageShell', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/components/organisms/PageShell')>();
  return {
    ...actual,
    PageShell: (props: React.ComponentProps<typeof actual.PageShell>) => (
      <>
        <div data-testid='dashboard-header' />
        <actual.PageShell {...props} />
      </>
    ),
  };
});

vi.mock('@/components/organisms/table', async () =>
  (await import('./tasks-page-client-table-mock')).createTasksTableMock(
    mockUnifiedTable
  )
);

vi.mock('@/components/features/dashboard/tasks/TaskRowActionMenu', () => ({
  TaskRowActionMenu: ({
    items,
  }: {
    items: ReadonlyArray<{
      readonly id?: string;
      readonly label?: string;
      readonly destructive?: boolean;
      readonly onClick?: () => void;
    }>;
  }) => (
    <div data-testid='task-row-action-menu'>
      {items
        .filter(item => item.id && item.label)
        .map(item => (
          <button
            key={item.id}
            type='button'
            data-menu-item-id={item.id}
            data-destructive={item.destructive ? 'true' : undefined}
            onClick={item.onClick}
          >
            {item.label}
          </button>
        ))}
    </div>
  ),
}));

vi.mock('@/components/atoms/table-action-menu/TableActionMenu', () => ({
  TableActionMenu: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

import { preloadRichTextEditor } from '@/components/organisms/RichTextEditor.lazy';
import { HeaderSearchSurfaceFromContext } from '@/components/shell/HeaderSearchSurfaceFromContext';
import {
  HeaderActionsProvider,
  useOptionalHeaderActions,
} from '@/contexts/HeaderActionsContext';

const { TasksPageClient } = await import(
  '@/components/features/dashboard/tasks/TasksPageClient'
);

function HeaderActionsHost() {
  const state = useOptionalHeaderActions();

  return (
    <div data-testid='header-actions-host'>
      <HeaderSearchSurfaceFromContext />
      {state?.headerActions}
    </div>
  );
}

function renderPage() {
  return render(
    <TooltipProvider>
      <HeaderActionsProvider>
        <HeaderActionsHost />
        <TasksPageClient />
      </HeaderActionsProvider>
    </TooltipProvider>
  );
}

function rerenderPage(view: ReturnType<typeof render>) {
  view.rerender(
    <TooltipProvider>
      <HeaderActionsProvider>
        <HeaderActionsHost />
        <TasksPageClient />
      </HeaderActionsProvider>
    </TooltipProvider>
  );
}

function TasksSearchActivityFixture() {
  const [searchOpen, setSearchOpen] = React.useState(false);
  return (
    <>
      <button type='button' onClick={() => setSearchOpen(current => !current)}>
        {searchOpen ? 'Return to tasks' : 'Open main Search'}
      </button>
      <React.Activity mode={searchOpen ? 'hidden' : 'visible'}>
        <TasksPageClient />
      </React.Activity>
    </>
  );
}
function renderPageInActivity() {
  return render(
    <TooltipProvider>
      <HeaderActionsProvider>
        <HeaderActionsHost />
        <TasksSearchActivityFixture />
      </HeaderActionsProvider>
    </TooltipProvider>
  );
}

// The page warms the editor before a person can open a task.
await preloadRichTextEditor();

describe('TasksPageClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    editorTestState.real = false;
    mockCreateTask.mockReset();
    mockUseCreate.mockReturnValue({ isPending: false });
    mockDeleteTask.mockReset();
    mockUpdateTask.mockReset();
    mockUpdateTaskAsync.mockReset().mockResolvedValue(undefined);
    mockMoveTask.mockReset();
    mockSetViewMode.mockClear();
    mockRegisterRightPanel.mockReset();
    mockRouterPush.mockReset();
    mockOpenChatWithPrompt.mockReset();
    mockToastError.mockReset();
    mockUseReleaseEntityQuery.mockClear();
    mockEntitySidebarShell.mockClear();
    mockUseTaskBoardQuery.mockClear();
    mockUseTasksQuery.mockClear();
    mockRefetchTasks.mockReset();
    mockRefetchTaskBoard.mockReset();
    mockUseAppFlag.mockReturnValue(false);
    mockUnifiedTable.mockReset();
    mockIsXlUp = true;
    mockIs2xlUp = true;
    mockWaitingCount = undefined;
    mockOpenCount = undefined;
    mockTasksData = [mockTask, mockTaskTwo];
    mockListQueryData = null;
    mockListQueryIsLoading = false;
    mockListQueryIsError = false;
    mockBoardQueryIsLoading = false;
    mockBoardQueryIsError = false;
    mockViewMode = 'list';
    mockViewModeHydrated = true;
    mockReleaseEntityData = { id: 'release-1', title: 'QA Release' };
    mockReleaseEntityIsError = false;
    mockReleaseEntityIsLoading = false;
  });

  afterEach(() => {
    sessionStorage.removeItem('tasks:last-created:profile-1');
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe('sidebar index (JOV-17988)', () => {
    it.each([
      ['open', { state: 'open', isMobile: false }, 'sidebar-index', 3],
      ['folded', { state: 'closed', isMobile: false }, 'document', 0],
      ['on a phone', { state: 'open', isMobile: true }, 'document', 0],
    ] as const)(
      'with the sidebar %s, places the open task list',
      (_label, sidebar, layout, sidebarRows) => {
        mockTasksData = [mockTaskTwo, mockPitchTask, mockJovieTask];
        render(
          <ShellIndexHarness sidebar={sidebar}>
            <TasksPageClient />
          </ShellIndexHarness>
        );
        openTask(mockTaskTwo);
        const pane = screen.getByTestId('task-list-pane');
        const rows = (root: HTMLElement) =>
          within(root).queryAllByTestId(/^task-line-row-/);
        expect(pane).toHaveAttribute('data-layout', layout);
        expect(rows(pane)).toHaveLength(3 - sidebarRows);
        expect(rows(screen.getByTestId('shell-index'))).toHaveLength(
          sidebarRows
        );
        expect(
          within(screen.getByTestId('task-document-pane')).getByRole('article')
        ).toHaveAccessibleName(mockTaskTwo.title);
      }
    );
  });

  describe('sidebar index always on (JOV-17988, Dec 24)', () => {
    const openSidebar = { state: 'open', isMobile: false } as const;
    beforeEach(async () => {
      const real = await vi.importActual<
        typeof import('@/lib/queries/useTaskMutations')
      >('@/lib/queries/useTaskMutations');
      mockUseCreate.mockImplementation(real.useCreateTaskMutation);
    });
    afterEach(resetBrowserQueryClientForTests);
    const shellPage = () => (
      <QueryProvider>
        <ShellIndexHarness sidebar={openSidebar}>
          <TasksPageClient />
        </ShellIndexHarness>
      </QueryProvider>
    );
    const index = () => screen.getByTestId('shell-index');
    const documentTitle = () =>
      within(screen.getByTestId('task-document-pane')).getByRole('article');
    const indexRowIds = () =>
      within(index())
        .queryAllByTestId(/^task-line-row-/)
        .map(row => row.dataset.testid?.replace('task-line-row-', ''));

    it.each(['Enter', 'Create'] as const)(
      'opens a new task via %s and keeps it in the compact list across reload',
      async method => {
        mockTasksData = [...existingTasks];
        mockCreateTask.mockImplementation(async () => {
          mockTasksData = [...mockTasksData, created];
          return created;
        });
        const view = render(shellPage());
        await submitDraft(method);
        expect(mockCreateTask).toHaveBeenCalledExactlyOnceWith({
          title: created.title,
        });
        expect(screen.getByLabelText('Task Title')).toHaveValue(created.title);
        expect(indexRowIds()).toContain(created.id);
        expect(indexRowIds()).toHaveLength(8);
        expect(
          screen.getByRole('button', { name: 'Show All 12' })
        ).toBeVisible();
        view.unmount();
        render(shellPage());
        expect(indexRowIds()).toContain(created.id);
        expect(indexRowIds()).toHaveLength(8);
      }
    );

    it.each(['DSP', 'tour'])(
      'reveals the created row under filter %s while the list refreshes',
      async query => {
        mockCreateTask.mockResolvedValue(created);
        render(shellPage());
        const filter = within(index()).getByLabelText('Filter Tasks');
        fireEvent.change(filter, { target: { value: query } });
        await submitDraft('Create');
        expect(filter).toHaveValue(query === 'tour' ? query : '');
        expect(indexRowIds()).toContain(created.id);
        expect(screen.getByLabelText('Task Title')).toHaveValue(created.title);
      }
    );

    it('protects unsaved edits and retains the create draft', async () => {
      render(shellPage());
      fireEvent.change(screen.getByLabelText('Task Title'), {
        target: { value: 'Still editing' },
      });
      await submitDraft('Enter');
      expect(mockCreateTask).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Task Title')).toHaveValue('Still editing');
      expect(screen.getByLabelText('New Task Name')).toHaveValue(created.title);
      expect(mockToastError).toHaveBeenCalledWith(
        'Wait for this task to save before opening another task.'
      );
    });

    it('protects edits made while create is in flight', async () => {
      const pending = Promise.withResolvers<TaskView>();
      mockCreateTask.mockReturnValue(pending.promise);
      render(shellPage());
      await submitDraft('Create');
      fireEvent.change(screen.getByLabelText('Task Title'), {
        target: { value: 'Still editing' },
      });
      await act(async () => pending.resolve(created));
      expect(screen.getByLabelText('Task Title')).toHaveValue('Still editing');
      expect(indexRowIds()).toContain(created.id);
    });

    it.each(['Enter', 'Create'] as const)(
      'retains the draft and selection on failed %s, then retries once',
      async method => {
        mockCreateTask
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValueOnce(created);
        render(shellPage());
        const before = indexRowIds();
        await submitDraft(method);
        expect(mockToastError).toHaveBeenCalledTimes(1);
        expect(mockToastError).toHaveBeenCalledWith("Couldn't create task");
        expect(indexRowIds()).toEqual(before);
        expect(screen.getByLabelText('New Task Name')).toHaveValue(
          created.title
        );
        expect(screen.getByLabelText('Task Title')).toHaveValue(
          mockTaskTwo.title
        );
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Create' }));
        });
        expect(mockCreateTask).toHaveBeenCalledTimes(2);
        expect(mockCreateTask).toHaveBeenLastCalledWith({
          title: created.title,
        });
        expect(screen.getByLabelText('Task Title')).toHaveValue(created.title);
        expect(mockToastError).toHaveBeenCalledTimes(1);
      }
    );

    it('opens the first task as the document with the list in the sidebar and no Back', () => {
      mockTasksData = [mockTaskTwo, mockPitchTask, mockJovieTask];
      render(shellPage());

      const [firstId] = indexRowIds();
      const first = mockTasksData.find(task => task.id === firstId);
      expect(screen.getByTestId('task-list-pane')).toHaveAttribute(
        'data-layout',
        'sidebar-index'
      );
      expect(documentTitle()).toHaveAccessibleName(first?.title);
      expect(
        within(screen.getByTestId('task-document-pane')).queryByRole('button', {
          name: 'Back',
        })
      ).not.toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(documentTitle()).toHaveAccessibleName(first?.title);
    });

    it('keeps a chosen task when the list changes and when the filter hides it', () => {
      mockTasksData = [mockTaskTwo, mockPitchTask, mockJovieTask];
      const view = render(shellPage());
      const chosen = mockTasksData.find(
        task => task.id === indexRowIds().at(-1)
      );
      if (!chosen) throw new Error('No last row');
      openTask(chosen);
      mockTasksData = [...mockTasksData];
      view.rerender(shellPage());
      expect(documentTitle()).toHaveAccessibleName(chosen.title);

      const filter = within(index()).getByLabelText('Filter Tasks');
      fireEvent.change(filter, { target: { value: 'zzz no match' } });
      expect(within(index()).getByRole('status')).toHaveTextContent(
        'No tasks match “zzz no match”'
      );
      expect(documentTitle()).toHaveAccessibleName(chosen.title);
      fireEvent.keyDown(filter, { key: 'Escape' });
      expect(filter).toHaveValue('');
      fireEvent.keyDown(filter, { key: 'Escape' });
      expect(documentTitle()).toHaveAccessibleName(chosen.title);
    });

    it('opens the row that takes a removed task’s place', () => {
      mockTasksData = [mockTaskTwo, mockPitchTask, mockJovieTask];
      const view = render(shellPage());
      const [firstId, secondId] = indexRowIds();
      mockTasksData = mockTasksData.filter(task => task.id !== firstId);
      view.rerender(shellPage());
      expect(documentTitle()).toHaveAccessibleName(
        mockTasksData.find(task => task.id === secondId)?.title
      );
    });

    it('shows a true empty state in the sidebar and the page with no tasks', () => {
      mockTasksData = [];
      mockListQueryData = [];
      render(shellPage());

      expect(within(index()).getByRole('status')).toHaveTextContent(
        'No open tasks'
      );
      expect(within(index()).getByLabelText('Filter Tasks')).toBeVisible();
      expect(screen.getByText('Your task list is empty')).toBeInTheDocument();
      expect(
        screen.queryByTestId('task-document-pane')
      ).not.toBeInTheDocument();
    });
  });

  it('renders a single unified filter menu button in the toolbar', () => {
    renderPage();

    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument();
    expect(screen.queryByText('All Statuses')).not.toBeInTheDocument();
    expect(screen.queryByText('All Priorities')).not.toBeInTheDocument();
    expect(screen.queryByText('All Assignees')).not.toBeInTheDocument();
  }, 10000);

  it('routes the empty-state release setup CTA through the app router', () => {
    mockTasksData = [];
    mockListQueryData = [];

    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Set Up Release' }));

    expect(mockRouterPush).toHaveBeenCalledWith(APP_ROUTES.RELEASES);
  });

  it.each([0, 1, 132])('uses uncapped stats for %i open tasks', count => {
    mockWaitingCount = 7;
    mockOpenCount = count;
    renderPage();
    expect(
      screen.getByText(`${count} Open Task${count === 1 ? '' : 's'}`)
    ).toBeVisible();
  });

  it('keeps idle assignments separate from live work', () => {
    mockTasksData = [{ ...mockJovieTask, agentStatus: 'idle' }];
    renderPage();
    expect(
      screen.getByRole('heading', { name: 'Assigned to Jovie, 1' })
    ).toBeVisible();
    expect(
      screen.queryByText(/Jovie working|In hand|Jovie is doing/)
    ).toBeNull();
  });

  it('counts only matching open rows under an assignee filter', () => {
    mockOpenCount = 132;
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];
    renderPage();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Jovie/ }));
    expect(screen.getByText('1 Open Task')).toBeVisible();
  });

  it('shows Done once in the task properties', () => {
    renderPage();
    openTask(mockTask);
    const properties = screen.getByRole('button', {
      name: /^Change Task Status/,
    }).parentElement!;
    // The test menu double keeps even closed menus mounted.
    expect(
      within(properties)
        .getAllByText('Done')
        .filter(label => !label.closest('[role=menu]'))
    ).toHaveLength(1);
  });

  it('fits a 120-character title measured at phone width without scrolling', () => {
    mockIsXlUp = false;
    const task = { ...mockTaskTwo, title: 'Paper skies '.repeat(10) };
    mockTasksData = [task];
    const height = vi
      .spyOn(Element.prototype, 'scrollHeight', 'get')
      .mockReturnValue(226);
    try {
      renderPage();
      openTask(task);
      expect(screen.getByLabelText('Task Title')).toHaveStyle({
        height: '226px',
        overflowY: 'hidden',
      });
    } finally {
      height.mockRestore();
    }
  });

  it('hides the empty list action while creating', () => {
    mockTasksData = [];
    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: 'New Task' })[0]);
    expect(screen.getByLabelText('New Task Name')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'New Task' })).toBeNull();
  });

  it('says Jovie has the work instead of calling the list empty', () => {
    mockTasksData = [mockJovieTask];
    mockListQueryData = [mockJovieTask];

    renderPage();

    expect(
      screen.queryByText('Your task list is empty')
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Jovie is doing, 1' })
    ).toBeInTheDocument();
    expect(getRenderedTaskIds()).toEqual(['task-jovie']);
  });

  it('keeps release detail loading disabled until a release context is opened', () => {
    renderPage();

    expect(mockUseReleaseEntityQuery).toHaveBeenCalledWith('profile-1', '');
    expect(
      mockUseReleaseEntityQuery.mock.calls.some(
        ([, releaseId]) => releaseId === 'release-1'
      )
    ).toBe(false);
  });

  it('renders the board workspace when board mode is active', () => {
    mockViewMode = 'board';

    renderPage();

    expect(screen.getByTestId('tasks-board')).toBeInTheDocument();
    expect(screen.queryByTestId('task-sectioned-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-list-pane').parentElement).toHaveClass(
      'lg:grid-cols-1'
    );

    fireEvent.click(screen.getByTestId('mock-board-card-task-2'));

    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
    expect(screen.getByTestId('task-document-pane')).toHaveClass('lg:flex');
    expect(screen.getByTestId('task-list-pane').parentElement).toHaveClass(
      'lg:grid-cols-[minmax(0,1fr)_minmax(18rem,20rem)]'
    );
  });

  it('counts both owners independently of the bell and assignee chip on a board with both assignees', () => {
    mockViewMode = 'board';
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];

    mockWaitingCount = 1;
    renderPage();

    const header = screen.getByTestId('tasks-workspace-subheader');
    expect(within(header).getByText('2 Open Tasks')).toBeInTheDocument();

    expect(screen.getByTestId('tasks-board')).toHaveAttribute(
      'data-show-assignee-chip',
      'true'
    );
    expect(
      screen.getByTestId('mock-board-card-task-jovie')
    ).toBeInTheDocument();
  });

  it('uses board data for the open task count when the list query is not loaded', () => {
    mockViewMode = 'board';
    mockListQueryData = undefined;
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];

    renderPage();

    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('tasks-workspace-subheader')).getByText(
        '2 Open Tasks'
      )
    ).toBeInTheDocument();
    for (const id of ['task-1', 'task-2', 'task-jovie']) {
      expect(screen.getByTestId(`mock-board-card-${id}`)).toBeInTheDocument();
    }
  });

  it('shows one full-width list and no second pane before a task is chosen', () => {
    renderPage();

    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
    expect(screen.queryByText('No Task Selected')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-list-pane')).toHaveAttribute(
      'data-layout',
      'list'
    );
    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
  });

  it('submits board moves through the move mutation', () => {
    mockViewMode = 'board';

    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Move board task' }));

    expect(mockMoveTask).toHaveBeenCalledWith(
      { taskId: 'task-2', toStatus: 'done' },
      expect.objectContaining({ onError: expect.any(Function) })
    );
  });

  it('splits desktop tasks into Yours, Jovie is doing and a quiet done line', () => {
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];

    renderPage();

    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('task-section-yours')).getByRole('heading', {
        name: 'Yours, 1',
      })
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('task-section-jovie')).getByRole('heading', {
        name: 'Jovie is doing, 1',
      })
    ).toBeInTheDocument();
    expect(getRenderedTaskIds()).toEqual(['task-2', 'task-jovie']);

    const doneToggle = screen.getByRole('button', { name: '1 Done' });
    expect(doneToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(doneToggle);

    expect(doneToggle).toHaveAttribute('aria-expanded', 'true');
    expect(getRenderedTaskIds()).toEqual(['task-2', 'task-jovie', 'task-1']);
  });

  it('keeps canonical desktop unselected until the user opens a task', () => {
    renderPage();

    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();

    openTask(mockTaskTwo);

    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
    expect(screen.getByTestId('task-list-pane')).toHaveAttribute(
      'data-layout',
      'document'
    );
  });

  it('collapses the list to a narrow left column and makes the task the wide document', () => {
    renderPage();

    openTask(mockTaskTwo);

    const list = screen.getByTestId('task-list-pane');
    const documentPane = screen.getByTestId('task-document-pane');
    expect(list).toHaveAttribute('data-task-list-density', 'narrow');
    expect(list).toHaveClass(
      'w-(--tasks-list-pane-width)',
      'flex-none',
      'border-r'
    );
    expect(documentPane).toHaveClass('flex-1');
    expect(documentPane).not.toHaveClass('absolute');
    expect(documentPane.className).not.toMatch(/shadow-popover|right-2|w-96/);
    expect(list.compareDocumentPosition(documentPane)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(
      within(documentPane).getByRole('article', { name: mockTaskTwo.title })
    ).toHaveClass('max-w-(--tasks-document-reading-width)');
    expect(queryTaskRow(mockTaskTwo.id)).toBeInTheDocument();
  });

  it('restores the full list, its scroll and focus when Back closes the document', async () => {
    vi.useFakeTimers();
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];
    renderPage();

    const list = screen.getByTestId('task-list-pane');
    list.scrollTop = 240;
    openTask(mockTaskTwo);
    list.scrollTop = 0;

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await act(async () => {
      vi.advanceTimersByTime(32);
    });
    expect(screen.getByTestId('task-list-pane')).toHaveAttribute(
      'data-layout',
      'list'
    );
    expect(screen.getByTestId('task-list-pane').scrollTop).toBe(240);
    expect(document.activeElement).toBe(
      within(
        screen.getByTestId(`task-line-row-${mockTaskTwo.id}`)
      ).getAllByRole('button')[0]
    );
    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
  });

  it('lets the shared row frame own task selection state', () => {
    renderPage();

    const row = screen.getByTestId('task-line-row-task-2');
    expect(row).not.toHaveAttribute('data-selected');

    openTask(mockTaskTwo);

    expect(screen.getByTestId('task-line-row-task-2')).toHaveAttribute(
      'data-selected',
      'true'
    );
  });

  it('resets the canonical detail selection when the assignee filter excludes the selected task', () => {
    mockTasksData = [mockTaskTwo, mockJovieTask];

    renderPage();

    openTask(mockTaskTwo);
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Jovie/ }));

    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
    expect(getRenderedTaskIds()).toEqual(['task-jovie']);
  });

  it('folds old release tasks into one line per release, apart from this week', () => {
    const oldRelease = {
      releaseId: 'release-old',
      releaseTitle: 'Paper Satellites',
      releaseDate: new Date('2024-05-02T00:00:00.000Z'),
      releaseArtworkUrl: null,
    } as const;
    mockTasksData = [
      mockTaskTwo,
      { ...mockTaskTwo, id: 'old-1', title: 'Pitch old single', ...oldRelease },
      {
        ...mockTaskTwo,
        id: 'old-2',
        title: 'Clear old credits',
        ...oldRelease,
      },
    ];

    renderPage();

    expect(getRenderedTaskIds()).toEqual(['task-2']);
    const releaseLine = screen.getByTestId('task-older-release-release-old');
    expect(releaseLine).toHaveTextContent('Paper Satellites');
    expect(releaseLine).toHaveTextContent('May 2, 2024');
    expect(releaseLine).toHaveTextContent('2 left');
    expect(releaseLine).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(releaseLine);

    expect(releaseLine).toHaveAttribute('aria-expanded', 'true');
    expect(getRenderedTaskIds()).toEqual(['task-2', 'old-1', 'old-2']);
  });

  it('shows at most 8 of Yours before Show all', () => {
    mockTasksData = Array.from({ length: 11 }, (_, index) => ({
      ...mockTaskTwo,
      id: `yours-${index}`,
      title: `Task ${index}`,
      position: index,
    }));

    renderPage();

    expect(getRenderedTaskIds()).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Show All 11' }));
    expect(getRenderedTaskIds()).toHaveLength(11);
    expect(
      screen.queryByRole('button', { name: /^Show All/ })
    ).not.toBeInTheDocument();
  });

  it('renders the task title editor as a textarea for wrapping document headings', () => {
    renderPage();
    openTask();

    const titleEditor = screen.getByLabelText('Task Title');
    expect(titleEditor.tagName).toBe('TEXTAREA');
    expect(titleEditor).toHaveValue(mockTaskTwo.title);
    expect(titleEditor.className).toContain('focus-visible:bg-');
    expect(titleEditor).toHaveStyle({ boxShadow: 'none' });

    const descriptionEditor = screen.getByLabelText('Task Description');
    expect(descriptionEditor.className).toContain('focus-visible:bg-');
    expect(descriptionEditor).toHaveStyle({ boxShadow: 'none' });
  });

  it('remounts the shared editor when switching tasks to clear undo history', () => {
    renderPage();
    openTask(mockTask);
    const firstEditor = screen.getByLabelText('Task Description');

    openTask(mockTaskTwo);

    const secondEditor = screen.getByLabelText('Task Description');
    expect(secondEditor).not.toBe(firstEditor);
    expect(secondEditor).toHaveValue(mockTaskTwo.description);
  });

  it('keeps the tasks subheader at the same compact header height as the page header', () => {
    renderPage();

    const pageHeader = screen.getByTestId('dashboard-header');
    const subheader = screen.getByTestId('tasks-workspace-subheader');

    expect(subheader.getBoundingClientRect().height).toBe(
      pageHeader.getBoundingClientRect().height
    );
  });

  it('shows the compact progress metadata for the selected task', () => {
    renderPage();
    openTask();

    expect(screen.getAllByText('In Progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Medium').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Me').length).toBeGreaterThan(0);
  });

  it('names task metadata controls with their visible value (WCAG 2.5.3 Label in Name)', () => {
    // @axe-core/playwright 4.14 flags label-content-name-mismatch when an
    // aria-label omits the visible text; that red Generate Screenshots check
    // blocked production promotion from 2026-10-19.
    renderPage();
    openTask();

    for (const [action, value] of [
      ['Change Task Status', 'In Progress'],
      ['Change Task Priority', 'Medium'],
      ['Change Task Assignee', 'Me'],
    ]) {
      const control = screen.getByRole('button', {
        name: new RegExp(`^${action} .*${value}`),
      });
      // Named from content, so axe's label-in-name rule cannot diverge.
      expect(control).not.toHaveAttribute('aria-label');
      expect(control).not.toHaveAttribute('aria-labelledby');
    }
  });

  it('renders separate list and document scroll regions on desktop', () => {
    renderPage();
    openTask();

    expect(screen.getByTestId('task-list-pane')).toHaveClass('overflow-y-auto');
    expect(
      screen.getByTestId('task-document-scroll-region')
    ).toBeInTheDocument();
  });

  it('keeps one shared loading canvas through the responsive-layout handoff', () => {
    mockListQueryData = undefined;
    mockListQueryIsLoading = true;

    renderPage();

    expect(
      screen.getByTestId('task-workspace-loading-rows')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('task-sectioned-list')).not.toBeInTheDocument();
  });

  it('does not fetch or swap canvas composition before saved view mode resolves', () => {
    mockViewMode = 'board';
    mockViewModeHydrated = false;

    renderPage();

    expect(screen.getByTestId('tasks-board')).toBeInTheDocument();
    expect(
      screen.queryByTestId('task-workspace-loading-rows')
    ).not.toBeInTheDocument();
    expect(mockUseTasksQuery.mock.calls.at(-1)?.[2]).toEqual({
      enabled: false,
    });
    expect(mockUseTaskBoardQuery.mock.calls.at(-1)?.[2]).toEqual({
      enabled: false,
    });
  });

  it('retains cached list content through saved view mode hydration', () => {
    mockViewModeHydrated = false;

    const view = renderPage();
    const workspace = screen.getByTestId('tasks-workspace');
    expect(workspace).toHaveAttribute('data-interactive-ready', 'false');

    expect(screen.getByTestId('task-sectioned-list')).toBeInTheDocument();
    expect(
      screen.queryByTestId('task-workspace-loading-rows')
    ).not.toBeInTheDocument();
    mockViewModeHydrated = true;
    rerenderPage(view);
    expect(workspace).toHaveAttribute('data-interactive-ready', 'true');
  });

  it('retains populated list content during a warm refetch', () => {
    mockListQueryIsLoading = true;

    renderPage();

    expect(screen.getByTestId('task-sectioned-list')).toBeInTheDocument();
    expect(
      screen.queryByTestId('task-workspace-loading-rows')
    ).not.toBeInTheDocument();
  });

  it('shows shell loading rows on mobile instead of flashing the empty state', () => {
    mockIsXlUp = false;
    mockListQueryData = undefined;
    mockListQueryIsLoading = true;

    renderPage();

    expect(
      screen.getByTestId('task-workspace-loading-rows')
    ).toBeInTheDocument();
    expect(screen.getByText('Loading tasks')).toBeInTheDocument();
    expect(
      screen.queryByText('Your task list is empty')
    ).not.toBeInTheDocument();

    const loadingRows = screen.getAllByTestId('task-loading-row');
    expect(loadingRows.length).toBeGreaterThan(0);
    for (const row of loadingRows) {
      expect(row.className).toContain('flex');
      expect(row.className).not.toContain('grid-cols-');
    }
  });

  it('renders the shared retry state when the task query fails', () => {
    mockListQueryIsError = true;

    renderPage();

    expect(screen.getByText("Couldn't Load Tasks")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(mockRefetchTasks).toHaveBeenCalledTimes(1);
  });

  it('replaces the task panel with the release panel, never both', () => {
    renderPage();
    openTask();

    fireEvent.click(screen.getByRole('button', { name: 'QA Release' }));

    expect(mockUseReleaseEntityQuery).toHaveBeenLastCalledWith(
      'profile-1',
      'release-1'
    );
    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-sectioned-list')).toBeInTheDocument();

    openTask();

    expect(screen.getByTestId('task-document-pane')).toBeInTheDocument();
    expect(mockRegisterRightPanel).toHaveBeenLastCalledWith(null);
  });

  it('registers the release side panel from the selected task document', () => {
    const view = renderPage();
    openTask();

    fireEvent.click(screen.getByRole('button', { name: 'QA Release' }));

    expect(mockUseReleaseEntityQuery).toHaveBeenLastCalledWith(
      'profile-1',
      'release-1'
    );
    const panel = mockRegisterRightPanel.mock.calls.at(-1)?.[0];
    expect(panel?.type).toEqual(expect.any(Function));
    // A page render with the same selection must reuse the panel element.
    rerenderPage(view);
    expect(mockRegisterRightPanel.mock.calls.at(-1)?.[0]).toBe(panel);
  });

  it("chooses the row whose release opens, so the panel never shows another row's release", () => {
    const otherReleaseTask = {
      ...mockTask,
      releaseId: 'release-2',
      releaseTitle: 'Other Release',
    } as const satisfies TaskView;
    mockTasksData = [otherReleaseTask, mockTaskTwo];
    renderPage();
    openTask(mockTaskTwo);

    const openRelease = getRowMenuItems(otherReleaseTask).find(
      item => item.id === 'open-release'
    );
    expect(openRelease).toBeDefined();
    act(() => {
      openRelease?.onClick();
    });

    expect(mockUseReleaseEntityQuery).toHaveBeenLastCalledWith(
      'profile-1',
      'release-2'
    );
    const rowButton = (task: TaskView) =>
      queryTaskRow(task.id)?.querySelector('button[aria-current]') ?? null;
    expect(rowButton(otherReleaseTask)).not.toBeNull();
    expect(rowButton(mockTaskTwo)).toBeNull();
    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
  });

  it('closes the release panel once its row is no longer chosen', () => {
    renderPage();
    openTask(mockTask);
    fireEvent.click(screen.getByRole('button', { name: 'QA Release' }));
    expect(mockUseReleaseEntityQuery).toHaveBeenLastCalledWith(
      'profile-1',
      'release-1'
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(mockUseReleaseEntityQuery).toHaveBeenLastCalledWith('profile-1', '');
    expect(mockRegisterRightPanel.mock.calls.at(-1)?.[0]).toBeNull();
  });

  it.each([
    ['loading', { isLoading: true }],
    ['error', { isError: true }],
    ['empty', {}],
  ] as const)(
    'uses the raised release recovery rail for the %s state',
    (status, queryState) => {
      mockReleaseEntityData = null;
      mockReleaseEntityIsError = queryState.isError ?? false;
      mockReleaseEntityIsLoading = queryState.isLoading ?? false;

      renderPage();
      openTask();
      fireEvent.click(screen.getByRole('button', { name: 'QA Release' }));
      const rightPanel = mockRegisterRightPanel.mock.calls.at(-1)?.[0];
      render(rightPanel as React.ReactElement);

      expect(mockEntitySidebarShell).toHaveBeenLastCalledWith(
        expect.objectContaining({
          workspaceSurface: 'raised',
        })
      );
      // DE-05: recovery copy names what happened, never "unavailable".
      expect(document.body.textContent).not.toMatch(
        /unavailable|not available/i
      );
      if (status === 'error') screen.getByText("Couldn't load this release");
    }
  );

  it('autosaves document edits and removes the manual save button', () => {
    renderPage();
    openTask();

    expect(
      screen.queryByRole('button', { name: /save task/i })
    ).not.toBeInTheDocument();

    const titleEditor = screen.getByLabelText('Task Title');
    fireEvent.change(titleEditor, {
      target: { value: 'Updated release handoff title' },
    });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(mockUpdateTaskAsync).toHaveBeenCalledWith({
      taskId: 'task-2',
      data: expect.objectContaining({
        title: 'Updated release handoff title',
        description: mockTaskTwo.description,
        descriptionContent: expect.objectContaining({ type: 'doc' }),
        expectedMutationVersion: mockTaskTwo.mutationVersion,
      }),
    });
  });

  it('retains failed task edits and retries from the stable save slot', async () => {
    mockUpdateTaskAsync
      .mockRejectedValueOnce(new Error('save failed'))
      .mockResolvedValueOnce(undefined);
    renderPage();
    openTask();

    fireEvent.change(screen.getByLabelText('Task Description'), {
      target: { value: 'Keep this unsaved context intact.' },
    });
    await act(async () => vi.advanceTimersByTime(500));

    expect(screen.getByText('Not saved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => vi.advanceTimersByTime(500));

    expect(mockUpdateTaskAsync).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('does not mark a newer edit saved when an older request finishes', async () => {
    let finishFirstSave: (() => void) | undefined;
    mockUpdateTaskAsync.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishFirstSave = resolve;
        })
    );
    renderPage();
    openTask();

    const descriptionEditor = screen.getByLabelText('Task Description');
    fireEvent.change(descriptionEditor, {
      target: { value: 'First draft' },
    });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByText('Saving…')).toBeInTheDocument();

    fireEvent.change(descriptionEditor, {
      target: { value: 'Newer draft that must remain dirty' },
    });
    act(() => vi.advanceTimersByTime(500));
    expect(mockUpdateTaskAsync).toHaveBeenCalledTimes(1);
    await act(async () => finishFirstSave?.());

    expect(screen.getByText('Edited')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(500));
    expect(mockUpdateTaskAsync).toHaveBeenCalledTimes(2);
  });

  it('resumes a debounced task draft after Search without a hidden write or discarded content', async () => {
    renderPageInActivity();
    openTask();
    const description = screen.getByLabelText('Task Description');
    fireEvent.change(description, {
      target: { value: 'Synthetic paused draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open main Search' }));
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mockUpdateTaskAsync).not.toHaveBeenCalled();
    expect(description).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Return to tasks' }));
    expect(screen.getByLabelText('Task Description')).toBe(description);
    expect(description).toHaveValue('Synthetic paused draft');
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
    expect(mockUpdateTaskAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          description: 'Synthetic paused draft',
        }),
      })
    );
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('keeps a newer task draft when an in-flight save completes while Search hides the route', async () => {
    let completeSave: ((task: TaskView) => void) | undefined;
    mockUpdateTaskAsync.mockImplementationOnce(
      () =>
        new Promise<TaskView>(resolve => {
          completeSave = resolve;
        })
    );
    renderPageInActivity();
    openTask();
    fireEvent.change(screen.getByLabelText('Task Description'), {
      target: { value: 'First synthetic draft' },
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.change(screen.getByLabelText('Task Description'), {
      target: { value: 'Newer synthetic draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open main Search' }));
    await act(async () => {
      completeSave?.({
        ...mockTaskTwo,
        description: 'First synthetic draft',
        mutationVersion: 8,
      });
    });
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Return to tasks' }));
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      'Newer synthetic draft'
    );
    expect(screen.getByText('Edited')).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mockUpdateTaskAsync).toHaveBeenCalledTimes(2);
    expect(mockUpdateTaskAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          description: 'Newer synthetic draft',
          expectedMutationVersion: 8,
        }),
      })
    );
  });

  it('preserves a save failure that settles while Search hides the task route', async () => {
    let rejectSave: ((error: Error) => void) | undefined;
    mockUpdateTaskAsync.mockImplementationOnce(
      () =>
        new Promise<TaskView>((_resolve, reject) => {
          rejectSave = reject;
        })
    );
    renderPageInActivity();
    openTask();
    fireEvent.change(screen.getByLabelText('Task Description'), {
      target: { value: 'Synthetic failed draft' },
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open main Search' }));
    await act(async () => {
      rejectSave?.(new Error('save failed'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Return to tasks' }));
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      'Synthetic failed draft'
    );
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      'Synthetic failed draft'
    );
  });

  it('blocks task switching until the active autosave finishes', async () => {
    let finishFirstSave: (() => void) | undefined;
    mockUpdateTaskAsync.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishFirstSave = resolve;
        })
    );
    renderPage();
    openTask(mockTask);

    fireEvent.change(screen.getByLabelText('Task Description'), {
      target: { value: 'Edit task A' },
    });
    act(() => vi.advanceTimersByTime(500));

    openTask(mockTaskTwo);
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      'Edit task A'
    );
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();

    await act(async () => finishFirstSave?.());
    expect(screen.getByText('Saved')).toBeInTheDocument();

    openTask(mockTaskTwo);
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      mockTaskTwo.description
    );
  });

  it('turns a remote task version into a conflict without overwriting the draft', () => {
    const view = renderPage();
    openTask();

    const titleEditor = screen.getByLabelText('Task Title');
    fireEvent.change(titleEditor, {
      target: { value: 'Unsaved metadata-safe title' },
    });

    mockTasksData = [
      {
        ...mockTaskTwo,
        title: 'Remote task title',
        priority: 'urgent',
        assigneeKind: 'human',
        mutationVersion: 8,
      },
      mockTask,
    ];

    rerenderPage(view);

    expect(screen.getByLabelText('Task Title')).toHaveValue(
      'Unsaved metadata-safe title'
    );

    expect(
      screen.getByText('Conflict · reload task changes')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Emit unchanged editor update' })
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.getByText('Conflict · reload task changes')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Task Title')).toHaveValue(
      'Unsaved metadata-safe title'
    );
    act(() => vi.advanceTimersByTime(500));
    expect(mockUpdateTaskAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(screen.getByLabelText('Task Title')).toHaveValue(
      'Remote task title'
    );
  });

  it('advances the editor version only after its own metadata update succeeds', () => {
    renderPage();
    openTask();

    const urgentChoice = within(screen.getByTestId('task-document-pane'))
      .getAllByText('Urgent')
      .map(node => node.closest('button'))
      .find((button): button is HTMLButtonElement => Boolean(button));
    if (!urgentChoice) throw new Error('Expected an urgent priority choice');
    fireEvent.click(urgentChoice);

    const [input, options] = mockUpdateTask.mock.calls.at(-1) ?? [];
    expect(input).toEqual({
      taskId: 'task-2',
      data: { priority: 'urgent', expectedMutationVersion: 7 },
    });
    act(() =>
      options?.onSuccess?.({ ...mockTaskTwo, mutationVersion: 8 } as TaskView)
    );

    fireEvent.change(screen.getByLabelText('Task Title'), {
      target: { value: 'Draft after local metadata update' },
    });
    act(() => vi.advanceTimersByTime(500));
    expect(mockUpdateTaskAsync).toHaveBeenCalledWith({
      taskId: 'task-2',
      data: expect.objectContaining({ expectedMutationVersion: 8 }),
    });
  });

  it('ignores a late metadata acknowledgement from the previously open task', () => {
    renderPage();
    openTask();
    const urgentChoice = within(screen.getByTestId('task-document-pane'))
      .getAllByText('Urgent')
      .map(node => node.closest('button'))
      .find((button): button is HTMLButtonElement => Boolean(button));
    if (!urgentChoice) throw new Error('Expected an urgent priority choice');
    fireEvent.click(urgentChoice);
    const [, options] = mockUpdateTask.mock.calls.at(-1) ?? [];

    openTask(mockTask);
    act(() =>
      options?.onSuccess?.({ ...mockTaskTwo, mutationVersion: 8 } as TaskView)
    );
    fireEvent.change(screen.getByLabelText('Task Title'), {
      target: { value: 'Task B keeps its own version' },
    });
    act(() => vi.advanceTimersByTime(500));

    expect(mockUpdateTaskAsync).toHaveBeenCalledWith({
      taskId: 'task-1',
      data: expect.objectContaining({ expectedMutationVersion: 7 }),
    });
  });

  it('shows the empty-description helper for supported release tasks', () => {
    mockTasksData = [mockHelperTask, mockTask];

    renderPage();
    openTask(mockHelperTask);

    expect(screen.getByTestId('task-description-helper')).toBeInTheDocument();
    expect(screen.getByLabelText('Task Title')).toHaveAttribute(
      'placeholder',
      'Task'
    );
    expect(screen.getByLabelText('Task Description')).not.toHaveAttribute(
      'placeholder'
    );
    expect(screen.getByText('Press Release')).toBeInTheDocument();
    expect(
      screen.getByText(/tag @Jovie and ask her to draft a first pass/i)
    ).toBeInTheDocument();
  });

  it('does not show the helper when the selected task already has a description', () => {
    renderPage();
    openTask();

    expect(
      screen.queryByTestId('task-description-helper')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      mockTaskTwo.description
    );
  });

  it('does not show the helper for manual empty-description tasks', () => {
    const manualTask = {
      ...mockTask,
      id: 'manual-task',
      description: null,
      releaseId: null,
      releaseTitle: null,
      metadata: null,
    } as const;

    mockTasksData = [manualTask, mockTask];

    renderPage();
    openTask(manualTask);

    expect(
      screen.queryByTestId('task-description-helper')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Task Description')).toBeInTheDocument();
  });

  it('hides the helper when the user clicks into the helper body', () => {
    mockTasksData = [mockHelperTask, mockTask];

    renderPage();
    openTask(mockHelperTask);

    fireEvent.click(screen.getByTestId('task-description-helper'));

    expect(
      screen.queryByTestId('task-description-helper')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Task Description')).toBeInTheDocument();
  });

  it('shows the helper for existing release tasks without helper metadata', () => {
    mockTasksData = [
      {
        ...mockHelperTask,
        metadata: {
          dueDaysOffset: -21,
        },
      },
      mockTask,
    ];

    renderPage();
    openTask(mockHelperTask);

    expect(screen.getByTestId('task-description-helper')).toBeInTheDocument();
    expect(screen.getByText('Press Release')).toBeInTheDocument();
  });

  it('hides the helper when the description editor receives focus', () => {
    mockTasksData = [mockHelperTask, mockTask];

    renderPage();
    openTask(mockHelperTask);

    fireEvent.focus(screen.getByLabelText('Task Description'));

    expect(
      screen.queryByTestId('task-description-helper')
    ).not.toBeInTheDocument();
  });

  it('hides the helper and keeps typed text in the editor', () => {
    mockTasksData = [mockHelperTask, mockTask];

    renderPage();
    openTask(mockHelperTask);

    const editor = screen.getByLabelText('Task Description');

    fireEvent.focus(editor);
    fireEvent.change(editor, {
      target: {
        value: 'H',
      },
    });

    expect(
      screen.queryByTestId('task-description-helper')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Task Description')).toHaveValue('H');
  });

  it('hides the helper before pasted text is written into the editor', () => {
    mockTasksData = [mockHelperTask, mockTask];

    renderPage();
    openTask(mockHelperTask);

    const editor = screen.getByLabelText('Task Description');

    fireEvent.focus(editor);
    fireEvent.paste(editor, {
      clipboardData: {
        getData: (type: string) => (type === 'text' ? 'Press copy' : ''),
      },
    });
    fireEvent.change(editor, {
      target: {
        value: 'Press copy',
      },
    });

    expect(
      screen.queryByTestId('task-description-helper')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Task Description')).toHaveValue('Press copy');
  }, 10000);

  it('does not dirty the editor when a helper link is clicked', () => {
    mockTasksData = [mockHelperTask, mockTask];

    renderPage();
    openTask(mockHelperTask);

    fireEvent.click(
      screen.getByRole('link', { name: 'UnitedMasters Promote Tab' })
    );

    expect(screen.getByTestId('task-description-helper')).toBeInTheDocument();
    expect(screen.getByLabelText('Task Description')).toHaveValue('');
  });

  it('renders previous and next task navigation controls', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '1 Done' }));
    openTask();

    expect(
      screen.getByRole('button', { name: 'Previous Task' })
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next Task' })).toBeEnabled();
  }, 10000);

  it('keeps the global search trigger inside the header actions host', () => {
    renderPage();

    const searchTrigger = within(
      screen.getByTestId('header-actions-host')
    ).getByRole('button', { name: /^Search Jovie/ });
    expect(searchTrigger).toHaveAttribute('data-app-search-trigger', 'true');
    expect(
      within(screen.getByTestId('header-actions-host')).queryByRole('button', {
        name: 'Create Task',
      })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'New Task' })
    ).toBeInTheDocument();
  }, 10000);

  it('does not open a second route-filter popup from the shell trigger', () => {
    renderPage();

    expect(
      screen.queryByRole('combobox', { name: 'Filter Tasks' })
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(screen.getByTestId('header-actions-host')).getByRole('button', {
        name: /^Search Jovie/,
      })
    );

    expect(
      screen.queryByRole('combobox', { name: 'Filter Tasks' })
    ).not.toBeInTheDocument();
  });

  it('keeps every task row to one line at one height', () => {
    mockTasksData = [
      mockTaskTwo,
      { ...mockTaskTwo, id: 'long', title: 'A very long title '.repeat(20) },
    ];
    renderPage();

    for (const id of ['task-2', 'long']) {
      const row = screen.getByTestId(`task-line-row-${id}`);
      expect(row).toHaveClass('h-9');
      expect(row).not.toHaveTextContent(/J-\d/);
    }
  });

  it('promotes the toolbar into create mode when new task is triggered', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'New Task' }));

    expect(screen.getByLabelText('New Task Name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('renders task property menus with shared menu contracts and selected rows', () => {
    renderPage();

    const surface = document.querySelector('[data-menu-surface="toolbar"]');
    expect(surface).toBeTruthy();

    const menuRows = Array.from(
      (surface as HTMLElement).querySelectorAll('[data-menu-row]')
    );

    expect(menuRows.length).toBeGreaterThan(0);
    expect(menuRows.some(row => row.textContent?.includes('In Progress'))).toBe(
      true
    );
  });

  it('adds a destructive delete action to the task context menu', () => {
    renderPage();

    const deleteItem = getRowMenuItems(mockTaskTwo).find(
      item => item.id === 'delete-task'
    );

    expect(deleteItem).toMatchObject({
      id: 'delete-task',
      label: 'Delete Task',
      destructive: true,
    });
  });

  it('opens chat with the task named in words when Generate Pitch is chosen', () => {
    mockTasksData = [mockTask, mockPitchTask];
    renderPage();

    const pitchItem = getRowMenuItems(mockPitchTask).find(
      item => item.id === 'generate-pitch'
    );
    expect(pitchItem).toMatchObject({ label: 'Generate Pitch' });

    act(() => {
      pitchItem?.onClick?.();
    });

    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockOpenChatWithPrompt).toHaveBeenCalledTimes(1);
    const [prompt] = mockOpenChatWithPrompt.mock.calls[0];
    expect(prompt).toContain('my task "Pitch to Spotify editorial playlists"');
    expect(prompt).toContain('@release:release-1[QA Release]');
  });

  it('tells the artist to link a release instead of opening chat when Generate Pitch has no release', () => {
    // The menu only offers Generate Pitch while the task has a release, so
    // the release is unlinked after the menu was built for this task.
    const pitchTask: { -readonly [K in keyof TaskView]: TaskView[K] } = {
      ...mockPitchTask,
    };
    mockTasksData = [mockTask, pitchTask];
    const view = renderPage();

    const pitchItem = getRowMenuItems(pitchTask).find(
      item => item.id === 'generate-pitch'
    );
    expect(pitchItem).toBeDefined();

    pitchTask.releaseId = null;
    pitchTask.releaseTitle = null;
    act(() => {
      pitchItem?.onClick?.();
    });

    expect(mockToastError).toHaveBeenCalledWith(
      'Link a release to generate its pitch.'
    );
    expect(mockOpenChatWithPrompt).not.toHaveBeenCalled();
    rerenderPage(view);
    expect(
      getRowMenuItems(pitchTask).some(item => item.id === 'generate-pitch')
    ).toBe(false);
  });

  it('opens a confirmation dialog before deleting a task from the context menu', () => {
    renderPage();

    const deleteItem = getRowMenuItems(mockTaskTwo).find(
      item => item.id === 'delete-task'
    );

    act(() => {
      deleteItem?.onClick?.();
    });

    const dialog = screen.getByRole('alertdialog', { name: 'Delete task?' });
    expect(dialog).toHaveTextContent('Delete task?');
    expect(dialog).toHaveTextContent(mockTaskTwo.title);

    const deleteButton = screen.getByRole('button', { name: /^Delete$/ });
    act(() => {
      fireEvent.click(deleteButton);
    });

    expect(mockDeleteTask).toHaveBeenCalledWith(mockTaskTwo.id);
  });

  it('does not delete a task when the confirmation dialog is cancelled', () => {
    renderPage();

    const deleteItem = getRowMenuItems(mockTaskTwo).find(
      item => item.id === 'delete-task'
    );

    act(() => {
      deleteItem?.onClick?.();
    });

    const cancelButton = screen.getByRole('button', { name: /^Cancel$/ });
    act(() => {
      fireEvent.click(cancelButton);
    });

    expect(mockDeleteTask).not.toHaveBeenCalled();
  });

  it('supports j and k keyboard navigation across visible tasks', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '1 Done' }));

    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j' });
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);

    fireEvent.keyDown(window, { key: 'j' });
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTask.title);

    fireEvent.keyDown(window, { key: 'k' });
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
  });

  it('lets keyboard navigation intentionally open the first canonical task from empty detail', () => {
    renderPage();

    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j' });

    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
  });

  it('mounts the real rich text editor with saved content without marking it edited', async () => {
    vi.useRealTimers();
    editorTestState.real = true;
    const rangeDescriptors = ['getClientRects', 'getBoundingClientRect'].map(
      name => ({
        name,
        descriptor: Object.getOwnPropertyDescriptor(Range.prototype, name),
      })
    );
    try {
      Object.defineProperty(Range.prototype, 'getClientRects', {
        configurable: true,
        value: () => [],
      });
      Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: () => new DOMRect(0, 0, 0, 0),
      });
      renderPage();
      openTask();
      await act(async () => {});
      expect(screen.getByLabelText('Task Description')).toHaveTextContent(
        mockTaskTwo.description!
      );
      expect(screen.queryByText('Edited')).not.toBeInTheDocument();
      expect(mockUpdateTaskAsync).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
    } finally {
      for (const { name, descriptor } of rangeDescriptors) {
        if (descriptor) {
          Object.defineProperty(Range.prototype, name, descriptor);
        } else {
          Reflect.deleteProperty(Range.prototype, name);
        }
      }
    }
  });

  it('closes after an unchanged editor callback without attempting a save', () => {
    renderPage();
    openTask();
    fireEvent.click(
      screen.getByRole('button', { name: 'Emit unchanged editor update' })
    );
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(mockUpdateTaskAsync).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
  });

  it('closes after reverting a title before autosave without writing the task', () => {
    renderPage();
    openTask();
    fireEvent.change(screen.getByLabelText('Task Title'), {
      target: { value: 'Temporary draft' },
    });
    fireEvent.change(screen.getByLabelText('Task Title'), {
      target: { value: mockTaskTwo.title },
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(mockUpdateTaskAsync).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
  });

  it('blocks Escape for a genuinely changed draft before autosave starts', () => {
    renderPage();
    openTask();
    fireEvent.change(screen.getByLabelText('Task Title'), {
      target: { value: 'Unsaved title' },
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Task Title')).toHaveValue('Unsaved title');
    expect(screen.getByText('Edited')).toBeInTheDocument();
    expect(mockUpdateTaskAsync).not.toHaveBeenCalled();
  });

  it('does not clear an active save when optimistic cache values match the local editor', () => {
    mockUpdateTaskAsync.mockImplementationOnce(
      () => new Promise<TaskView>(() => {})
    );
    const view = renderPage();
    openTask();
    fireEvent.change(screen.getByLabelText('Task Title'), {
      target: { value: 'Optimistic title' },
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    mockTasksData = [{ ...mockTaskTwo, title: 'Optimistic title' }, mockTask];
    rerenderPage(view);
    fireEvent.click(
      screen.getByRole('button', { name: 'Emit unchanged editor update' })
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Task Title')).toHaveValue('Optimistic title');
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
  });

  it('keeps a reverted draft open while its earlier save is active or not yet reflected in the task cache', async () => {
    let finishSave: ((task: TaskView) => void) | undefined;
    mockUpdateTaskAsync.mockImplementationOnce(
      () =>
        new Promise<TaskView>(resolve => {
          finishSave = resolve;
        })
    );
    renderPage();
    openTask();
    const title = screen.getByLabelText('Task Title');
    fireEvent.change(title, { target: { value: 'In-flight title' } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.change(title, { target: { value: mockTaskTwo.title } });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
    await act(async () => {
      finishSave?.({
        ...mockTaskTwo,
        title: 'In-flight title',
        mutationVersion: 8,
      });
    });
    expect(screen.getByText('Edited')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
  });

  it('preserves a failed save and draft when the editor emits an unchanged callback', async () => {
    mockUpdateTaskAsync.mockRejectedValueOnce(new Error('save failed'));
    renderPage();
    openTask();
    fireEvent.change(screen.getByLabelText('Task Description'), {
      target: { value: 'Unsaved draft' },
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Emit unchanged editor update' })
    );
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(mockUpdateTaskAsync).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByLabelText('Task Description')).toHaveValue(
      'Unsaved draft'
    );
  });

  it('closes the canonical task detail with Escape from the ambient task surface', () => {
    renderPage();

    openTask(mockTaskTwo);
    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
    expect(screen.queryByTestId('task-document-pane')).not.toBeInTheDocument();
  });

  it('keeps task keyboard navigation out of text editors', () => {
    renderPage();
    openTask();

    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);

    fireEvent.keyDown(screen.getByLabelText('Task Title'), { key: 'j' });

    expect(screen.getByLabelText('Task Title')).toHaveValue(mockTaskTwo.title);
  });

  it('does not auto-select a task on narrower layouts', () => {
    mockIsXlUp = false;

    renderPage();

    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-sectioned-list')).toBeInTheDocument();
  });

  it('keeps a create-task affordance visible below the desktop breakpoint', () => {
    mockIsXlUp = false;

    renderPage();

    expect(
      screen.getByRole('button', { name: 'New Task' })
    ).toBeInTheDocument();
  });

  it('renders the mobile list shell without duplicate search and opens task detail on tap', () => {
    mockIsXlUp = false;

    renderPage();

    expect(
      within(screen.getByTestId('task-section-yours')).getByRole('heading', {
        name: 'Yours, 1',
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Filter Tasks' })
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('task-line-row-task-2')).toHaveAttribute(
      'data-shell-list-row',
      'true'
    );

    openTask(mockTaskTwo);

    expect(screen.getByLabelText('Task Title')).toBeInTheDocument();
  });

  it('opens done work on mobile from one quiet line without opening a detail pane', () => {
    mockIsXlUp = false;
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];

    renderPage();

    expect(getRenderedTaskIds()).toEqual(['task-2', 'task-jovie']);
    expect(screen.queryByText(mockTask.title)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '1 Done' }));

    expect(getRenderedTaskIds()).toEqual(['task-2', 'task-jovie', 'task-1']);
    expect(screen.getByText(mockTask.title)).toBeInTheDocument();
    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
  });

  it('opens a task on mobile as its own page with Back at the top left', () => {
    mockIsXlUp = false;
    mockTasksData = [mockTask, mockTaskTwo, mockJovieTask];

    renderPage();

    openTask(mockJovieTask);

    expect(screen.getByLabelText('Task Title')).toHaveValue(
      mockJovieTask.title
    );
    expect(screen.getByTestId('task-list-pane')).toHaveClass('hidden');
    expect(screen.getByTestId('task-document-pane')).toHaveClass('flex-1');
    const back = screen.getByRole('button', { name: 'Back' });
    expect(
      within(screen.getByTestId('task-document-scroll-region')).getAllByRole(
        'button'
      )[0]
    ).toBe(back);

    fireEvent.click(back);

    expect(screen.queryByLabelText('Task Title')).not.toBeInTheDocument();
    expect(screen.getByTestId('task-sectioned-list')).toBeInTheDocument();
  });
});

describe('TasksPageClient metadata controls (JOV-12567)', () => {
  it('draws stage and priority pills at the 28px control height on their column', () => {
    const source = readFileSync(
      resolve(
        __dirname,
        '../../../components/features/dashboard/tasks/TasksPageClient.tsx'
      ),
      'utf8'
    );

    expect(source).toContain(
      '-mx-2 relative inline-flex h-7 min-w-0 items-center rounded-full px-2'
    );
    expect(source).toContain('sm:before:h-7 sm:before:min-w-0');
    expect(source).not.toContain('-mx-1 relative inline-flex h-8');
  });
});
