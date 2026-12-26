import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  createDemoBusyTasks,
  createDemoManyYours,
  DEMO_TASKS_NOW,
} from '@/lib/tasks/fixtures/task-sections';
import { buildTaskSections } from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TaskLineDensityContext } from './TaskListRow';
import { TaskSectionedList, TaskSidebarIndexList } from './TaskSectionedList';

function Harness({
  tasks,
  onOpenTask = vi.fn(),
}: Readonly<{ tasks: TaskView[]; onOpenTask?: (task: TaskView) => void }>) {
  const [showAllYours, setShowAllYours] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [openReleaseIds, setOpenReleaseIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  return (
    <TaskSectionedList
      sections={buildTaskSections(tasks, DEMO_TASKS_NOW)}
      selectedTaskId='yours-pitch'
      onOpenTask={onOpenTask}
      renderActions={task => (
        <button type='button' aria-label={`Actions for ${task.title}`} />
      )}
      showAllYours={showAllYours}
      onShowAllYours={() => setShowAllYours(true)}
      openReleaseIds={openReleaseIds}
      onToggleRelease={releaseId =>
        setOpenReleaseIds(current => new Set([...current, releaseId]))
      }
      showDone={showDone}
      onToggleDone={() => setShowDone(current => !current)}
      now={DEMO_TASKS_NOW}
    />
  );
}

function rowIds() {
  return screen
    .queryAllByTestId(/^task-line-row-/)
    .map(row => row.dataset.testid?.replace('task-line-row-', ''));
}

describe('TaskSectionedList', () => {
  it('opens actions for the exact task in the sidebar index', async () => {
    const getMenuItems = vi.fn((task: TaskView) => [
      { id: 'select', label: task.title, onClick: vi.fn() },
    ]);
    render(
      <TaskSidebarIndexList
        query=''
        sections={buildTaskSections(createDemoBusyTasks(), DEMO_TASKS_NOW)}
        selectedTaskId={null}
        onOpenTask={vi.fn()}
        getMenuItems={getMenuItems}
        showAllYours
        onShowAllYours={vi.fn()}
        openReleaseIds={new Set()}
        onToggleRelease={vi.fn()}
        showDone={false}
        onToggleDone={vi.fn()}
      />
    );
    const row = screen.getAllByTestId(/^task-line-row-/)[0];
    fireEvent.contextMenu(row);
    const task = getMenuItems.mock.calls.find(
      ([item]) => 'task-line-row-' + item.id === row.dataset.testid
    )?.[0];
    expect(await screen.findByRole('menuitem')).toHaveTextContent(task!.title);
  });
  it('reads as Yours, Jovie is doing, folded old releases and a done line', async () => {
    const { container } = render(<Harness tasks={createDemoBusyTasks()} />);

    expect(
      screen.getByRole('heading', { name: 'Yours, 4' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Jovie is doing, 3' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'Older work, tidy when you like',
      })
    ).toBeInTheDocument();
    expect(rowIds()).toHaveLength(7);

    const lowSun = screen.getByTestId('task-older-release-release-low-sun');
    expect(lowSun).toHaveTextContent('Low Sun');
    expect(lowSun).toHaveTextContent('14 March 2019');
    expect(lowSun).toHaveTextContent('12 left');
    expect(lowSun.lastElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(lowSun.lastElementChild).toHaveClass('w-6');
    expect(screen.getByRole('button', { name: '41 Done' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByTestId('task-line-row-yours-pitch')).toHaveTextContent(
      'Approve the pitch for First FrostFirst FrostToday'
    );
    await expectNoA11yViolations(container);
  });

  it('keeps section headings in view and reads release days in UTC', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      render(<Harness tasks={createDemoBusyTasks()} />);

      expect(screen.getByRole('heading', { name: 'Yours, 4' })).toHaveClass(
        'sticky',
        'top-0'
      );
      expect(
        screen.getByTestId('task-older-release-release-paper-satellites')
      ).toHaveTextContent('2 May 2024');
    } finally {
      process.env.TZ = tz;
    }
  });

  it('opens an old release and the done list in place', async () => {
    const user = userEvent.setup();
    render(<Harness tasks={createDemoBusyTasks()} />);

    await user.click(screen.getByTestId('task-older-release-release-low-sun'));
    expect(rowIds()).toHaveLength(7 + 12);
    expect(
      screen.getByTestId('task-older-release-release-low-sun')
    ).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: '41 Done' }));
    expect(rowIds()).toHaveLength(7 + 12 + 41);
  });

  it('caps Yours at 8 rows until Show all', async () => {
    const user = userEvent.setup();
    render(<Harness tasks={createDemoManyYours(60)} />);

    expect(rowIds()).toHaveLength(8);
    await user.click(screen.getByRole('button', { name: 'Show All 60' }));
    expect(rowIds()).toHaveLength(60);
  });

  it('opens a task from its row and keeps the row actions separate', async () => {
    const user = userEvent.setup();
    const onOpenTask = vi.fn();
    render(<Harness tasks={createDemoBusyTasks()} onOpenTask={onOpenTask} />);

    const row = screen.getByTestId('task-line-row-yours-cover');
    await user.click(
      within(row).getByRole('button', {
        name: /^Pick a cover for the live video/,
      })
    );
    expect(onOpenTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'yours-cover' })
    );

    await user.click(
      within(row).getByRole('button', {
        name: 'Actions for Pick a cover for the live video',
      })
    );
    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-line-row-yours-pitch')).toHaveAttribute(
      'data-selected',
      'true'
    );
  });

  it('renders nothing for an empty list so the page owns the empty state', () => {
    render(<Harness tasks={[]} />);

    expect(screen.getByTestId('task-sectioned-list')).toBeEmptyDOMElement();
  });

  it('folds old releases to name and count in the sidebar index', () => {
    render(
      <TaskLineDensityContext.Provider value='index'>
        <Harness tasks={createDemoBusyTasks()} />
      </TaskLineDensityContext.Provider>
    );

    const lowSun = screen.getByTestId('task-older-release-release-low-sun');
    expect(lowSun).toHaveTextContent('12 left');
    expect(lowSun).not.toHaveTextContent('14 March 2019');
    expect(lowSun.querySelector('.w-6')).toBeNull();
    expect(screen.getByTestId('task-line-row-yours-pitch')).toHaveTextContent(
      /^Approve the pitch for First Frost$/
    );
    // Headings, rows, folded releases and section gaps keep the icons' pitch.
    const pitch = 'h-(--app-shell-sidebar-row-height)';
    expect(screen.getByRole('heading', { name: /^Yours/ })).toHaveClass(pitch);
    expect(lowSun).toHaveClass(pitch);
    expect(screen.getByTestId('task-sectioned-list')).toHaveClass(
      'gap-(--app-shell-sidebar-row-height)'
    );
  });

  it('says when there is nothing to list, and shows nothing while loading', () => {
    const props = {
      query: '',
      sections: buildTaskSections([]),
      selectedTaskId: null,
      onOpenTask: vi.fn(),
      showAllYours: false,
      onShowAllYours: vi.fn(),
      openReleaseIds: new Set<string>(),
      onToggleRelease: vi.fn(),
      showDone: false,
      onToggleDone: vi.fn(),
    };
    const view = render(<TaskSidebarIndexList {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent('No open tasks');
    view.rerender(<TaskSidebarIndexList {...props} isLoading />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says when the sidebar filter matches nothing', () => {
    render(
      <TaskSidebarIndexList
        query=' zzz '
        sections={buildTaskSections([])}
        selectedTaskId={null}
        onOpenTask={vi.fn()}
        showAllYours={false}
        onShowAllYours={vi.fn()}
        openReleaseIds={new Set()}
        onToggleRelease={vi.fn()}
        showDone={false}
        onToggleDone={vi.fn()}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'No tasks match “zzz”'
    );
  });
});
