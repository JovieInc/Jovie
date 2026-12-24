import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useCallback, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  SidebarContext,
  type SidebarContextValue,
} from '@/components/shell/SidebarContext';
import { SidebarContextualIndex } from '@/components/shell/SidebarContextualIndex';
import {
  ShellSidebarOverrideProvider,
  useShellContextualIndex,
} from '@/contexts/ShellSidebarOverrideContext';
import {
  createDemoTask,
  DEMO_JOVIE,
  DEMO_PITCH_TASK,
  DEMO_YOURS,
} from '@/lib/tasks/fixtures/task-sections';
import { buildTaskSections } from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import {
  useRegisterTaskSidebarIndex,
  useTaskSidebarIndexState,
} from './useTaskSidebarIndex';

const TASKS: readonly TaskView[] = [
  ...DEMO_YOURS,
  ...DEMO_JOVIE,
  createDemoTask({ id: 'accent', title: 'Send the café set list' }),
];

function ShellHost() {
  const index = useShellContextualIndex();
  return index ? (
    <SidebarContextualIndex search={index.search} nav={<span />}>
      {index.content}
    </SidebarContextualIndex>
  ) : null;
}

function TasksPage({
  initialTaskId,
  available,
  loading,
}: {
  initialTaskId: string | null;
  available: boolean;
  loading: boolean;
}) {
  const [selectedTaskId, setSelectedTaskId] = useState(initialTaskId);
  const [showDone, setShowDone] = useState(false);
  const sections = buildTaskSections(TASKS);
  const index = useTaskSidebarIndexState({
    isAvailable: available,
    tasks: TASKS,
    sections,
    openReleaseIds: new Set(),
    showAllYours: false,
    showDone,
  });
  const openTask = useCallback((task: TaskView) => {
    setSelectedTaskId(task.id);
  }, []);
  const toggleDone = useCallback(() => setShowDone(value => !value), []);
  useRegisterTaskSidebarIndex(index, {
    selectedTaskId,
    isLoading: loading,
    onOpenTask: openTask,
    onShowAllYours: vi.fn(),
    onToggleRelease: vi.fn(),
    onToggleDone: toggleDone,
  });
  return <output data-testid='open-task'>{selectedTaskId ?? 'none'}</output>;
}

function renderIndex({
  sidebar = { state: 'open', isMobile: false },
  initialTaskId = DEMO_PITCH_TASK.id,
  available = true,
  loading = false,
}: {
  sidebar?: Pick<SidebarContextValue, 'state' | 'isMobile'>;
  initialTaskId?: string | null;
  available?: boolean;
  loading?: boolean;
} = {}) {
  const value: SidebarContextValue = {
    ...sidebar,
    open: sidebar.state === 'open',
    isPreview: false,
    isFloating: false,
    setOpen: vi.fn(),
    openMobile: false,
    setOpenMobile: vi.fn(),
    toggleSidebar: vi.fn(),
  };
  render(
    <SidebarContext.Provider value={value}>
      <ShellSidebarOverrideProvider>
        <ShellHost />
        <TasksPage
          initialTaskId={initialTaskId}
          available={available}
          loading={loading}
        />
      </ShellSidebarOverrideProvider>
    </SidebarContext.Provider>
  );
}

const indexRowIds = () =>
  within(screen.getByTestId('tasks-contextual-index'))
    .queryAllByTestId(/^task-line-row-/)
    .map(row => row.dataset.testid?.replace('task-line-row-', ''));
const openTaskId = () => screen.getByTestId('open-task').textContent;
const search = () => screen.getByRole('searchbox', { name: 'Filter Tasks' });

describe('useTaskSidebarIndex', () => {
  it('shows the index in the open desktop sidebar even before a task opens', () => {
    renderIndex({ initialTaskId: null });
    expect(screen.getByTestId('tasks-contextual-index')).toBeInTheDocument();
    expect(search()).toBeVisible();
  });

  it('leaves the sidebar alone where the page keeps its own list', () => {
    renderIndex({ available: false });
    expect(screen.queryByTestId('tasks-contextual-index')).toBeNull();
  });

  it('shows no rows and no empty line while tasks load', () => {
    renderIndex({ loading: true });
    expect(indexRowIds()).toEqual([]);
    expect(
      within(screen.getByTestId('tasks-contextual-index')).queryByRole('status')
    ).toBeNull();
  });

  it.each([
    ['folded', { state: 'closed', isMobile: false }],
    ['on a phone', { state: 'open', isMobile: true }],
  ] as const)('leaves the sidebar alone when %s', (_label, sidebar) => {
    renderIndex({ sidebar });
    expect(screen.queryByTestId('tasks-contextual-index')).toBeNull();
  });

  it('lists the page rows with titles only', () => {
    renderIndex();
    expect(indexRowIds()).toEqual(
      expect.arrayContaining([DEMO_PITCH_TASK.id, 'accent'])
    );
    expect(screen.getByTestId('task-line-row-yours-pitch')).toHaveTextContent(
      /^Approve the pitch for First Frost$/
    );
  });

  it('filters on every word, ignoring case and accents, and says when nothing matches', () => {
    renderIndex();

    fireEvent.change(search(), { target: { value: 'CAFE set' } });
    expect(indexRowIds()).toEqual(['accent']);

    fireEvent.change(search(), { target: { value: 'nothing like this' } });
    expect(indexRowIds()).toEqual([]);
    expect(
      within(screen.getByTestId('tasks-contextual-index')).getByRole('status')
    ).toHaveTextContent('No tasks match “nothing like this”');

    fireEvent.click(screen.getByRole('button', { name: 'Clear Filter Tasks' }));
    expect(indexRowIds()).toContain(DEMO_PITCH_TASK.id);
  });

  it('moves through the listed tasks with the arrow keys', () => {
    renderIndex();
    const ids = indexRowIds();
    const start = ids.indexOf(DEMO_PITCH_TASK.id);

    act(() => {
      fireEvent.keyDown(search(), { key: 'ArrowDown' });
    });
    expect(openTaskId()).toBe(ids[start + 1]);
    act(() => {
      fireEvent.keyDown(search(), { key: 'ArrowUp' });
    });
    expect(openTaskId()).toBe(DEMO_PITCH_TASK.id);
  });

  it('opens the first match on Enter when the open task is filtered out', () => {
    renderIndex();
    fireEvent.change(search(), { target: { value: 'café' } });
    act(() => {
      fireEvent.keyDown(search(), { key: 'Enter' });
    });
    expect(openTaskId()).toBe('accent');
  });

  it('clears the filter on Escape, then leaves the field with the task still open', () => {
    renderIndex();
    fireEvent.change(search(), { target: { value: 'café' } });

    act(() => {
      fireEvent.keyDown(search(), { key: 'Escape' });
    });
    expect(search()).toHaveValue('');
    expect(openTaskId()).toBe(DEMO_PITCH_TASK.id);

    search().focus();
    act(() => {
      fireEvent.keyDown(search(), { key: 'Escape' });
    });
    expect(search()).not.toHaveFocus();
    expect(openTaskId()).toBe(DEMO_PITCH_TASK.id);
    expect(screen.getByTestId('tasks-contextual-index')).toBeInTheDocument();
  });
});
