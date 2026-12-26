import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  createDemoTask,
  DEMO_PITCH_TASK,
  DEMO_TASKS_NOW,
  DEMO_TIDAL_TASK,
} from '@/lib/tasks/fixtures/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  TaskLineDensityContext,
  TaskLineRow,
  TaskListRow,
} from './TaskListRow';

const task: TaskView = {
  id: 'task-1',
  taskNumber: 12,
  creatorProfileId: 'profile-1',
  title: 'Upload final master to distributor',
  description: null,
  status: 'in_progress',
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
  releaseTitle: 'QA Release',
  parentTaskId: null,
  category: null,
  scheduledFor: null,
  startedAt: null,
  completedAt: null,
  position: 0,
  sourceTemplateId: null,
  metadata: null,
  createdAt: new Date('2026-04-01T00:00:00.000Z'),
  updatedAt: new Date('2026-04-01T00:00:00.000Z'),
};

describe('TaskListRow', () => {
  it('opens the release from its button without activating the row', async () => {
    const user = userEvent.setup();
    const onOpenRelease = vi.fn();
    const onRowClick = vi.fn();
    // A click that bubbles past the row would reach the document body.
    document.body.addEventListener('click', onRowClick);
    const { container } = render(
      <TaskListRow task={task} onOpenRelease={onOpenRelease} />
    );

    await user.click(screen.getByRole('button', { name: /QA Release/ }));
    document.body.removeEventListener('click', onRowClick);
    expect(onOpenRelease).toHaveBeenCalledWith(task);
    expect(onRowClick).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('omits the release button when the task has no release', async () => {
    const { container } = render(
      <TaskListRow
        task={{ ...task, releaseId: null, releaseTitle: null }}
        onOpenRelease={vi.fn()}
      />
    );

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('J-12')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('hides the title when the detail pane owns it', () => {
    render(<TaskListRow task={task} hideTitle onOpenRelease={vi.fn()} />);
    expect(screen.queryByText(task.title)).toBeNull();
  });

  it('shows identifierLabel in place of the J-number and keeps J-number by default', () => {
    const { unmount } = render(
      <TaskListRow
        task={task}
        identifierLabel='JOV-123'
        onOpenRelease={vi.fn()}
      />
    );
    expect(screen.getByText('JOV-123')).toBeInTheDocument();
    expect(screen.queryByText('J-12')).toBeNull();
    unmount();

    render(<TaskListRow task={task} onOpenRelease={vi.fn()} />);
    expect(screen.getByText('J-12')).toBeInTheDocument();
  });
});

describe('TaskLineRow', () => {
  it('keeps Undo separate from opening the task and suppresses redundant actions', async () => {
    const undo = vi.fn();
    const onOpen = vi.fn();
    const pending = new Map([
      [
        task.id,
        { task, index: 0, phase: 'available' as const, undo, pause: vi.fn() },
      ],
    ]);
    const { container } = render(
      <TaskLineRow
        task={task}
        variant='yours'
        onOpen={onOpen}
        actionSlot='More'
        completion={{ pending, finish: vi.fn(), project: rows => rows }}
      />
    );
    expect(screen.queryByText('More')).toBeNull();
    expect(screen.getByTitle(task.title)).toHaveClass('text-secondary-token');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
  it('is one line: circle, title, what it belongs to and when', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { container } = render(
      <TaskLineRow
        task={DEMO_PITCH_TASK}
        variant='yours'
        onOpen={onOpen}
        now={DEMO_TASKS_NOW}
      />
    );

    const row = screen.getByTestId('task-line-row-yours-pitch');
    expect(row).toHaveClass('h-9');
    expect(row).toHaveTextContent(
      'Approve the pitch for First FrostFirst FrostToday'
    );
    expect(row).not.toHaveTextContent(/J-\d/);
    expect(row.querySelector('[style*="background"]')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: /Approve the pitch for First Frost/ })
    );
    expect(onOpen).toHaveBeenCalledWith(DEMO_PITCH_TASK);
    await expectNoA11yViolations(container);
  });

  it('says what Jovie is doing instead of a due pill', () => {
    render(
      <TaskLineRow
        task={DEMO_TIDAL_TASK}
        variant='jovie'
        onOpen={vi.fn()}
        now={DEMO_TASKS_NOW}
      />
    );

    expect(screen.getByTestId('task-line-row-jovie-tidal')).toHaveTextContent(
      'Finding Night Ferry on TidalWorking on it'
    );
  });

  it('shows the full US completion date for a done row', () => {
    const finished = createDemoTask({
      id: 'finished',
      title: 'Check the mix',
      status: 'done',
      completedAt: new Date(2026, 11, 26, 12),
    });
    render(<TaskLineRow task={finished} variant='done' onOpen={vi.fn()} />);
    expect(screen.getByTestId('task-line-row-finished')).toHaveTextContent(
      'December 26, 2026'
    );
  });

  it('truncates a very long title instead of wrapping', () => {
    const title = 'Confirm the Copenhagen set time '.repeat(10).trim();
    render(
      <TaskLineRow
        task={createDemoTask({ id: 'long', title, category: 'show' })}
        variant='yours'
        onOpen={vi.fn()}
        now={DEMO_TASKS_NOW}
      />
    );

    expect(screen.getByText(title)).toHaveClass('truncate');
    expect(screen.getByText('Show')).toHaveClass('truncate');
  });

  it('drops what it belongs to beside an open task, keeping title and when', () => {
    render(
      <TaskLineDensityContext.Provider value='narrow'>
        <TaskLineRow
          task={DEMO_PITCH_TASK}
          variant='yours'
          onOpen={vi.fn()}
          now={DEMO_TASKS_NOW}
        />
      </TaskLineDensityContext.Provider>
    );

    expect(screen.getByTestId('task-line-row-yours-pitch')).toHaveTextContent(
      /^Approve the pitch for First FrostToday$/
    );
  });

  it('keeps only the title in the sidebar index beside the global icons', () => {
    render(
      <TaskLineDensityContext.Provider value='index'>
        <TaskLineRow
          task={DEMO_PITCH_TASK}
          variant='yours'
          onOpen={vi.fn()}
          now={DEMO_TASKS_NOW}
        />
      </TaskLineDensityContext.Provider>
    );

    const row = screen.getByTestId('task-line-row-yours-pitch');
    expect(row).toHaveTextContent(/^Approve the pitch for First Frost$/);
    // Row actions fade in on this row's hover or focus, not the sidebar's.
    expect(row).toHaveClass('group');
    // One row pitch with the global icons, so each row sits on an icon's line.
    expect(row).toHaveClass('h-(--app-shell-sidebar-row-height)');
    expect(row).not.toHaveClass('h-9');
  });
});
