import { TooltipProvider } from '@jovie/ui';
import { render as rtlRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  type ComponentProps,
  createRef,
  type ReactElement,
  useState,
} from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TableEmptyState } from '@/components/organisms/table';
import type { TaskView } from '@/lib/tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TasksPageWorkspaceToolbar } from './TasksPageWorkspaceToolbar';

type ToolbarProps = ComponentProps<typeof TasksPageWorkspaceToolbar>;

const selectedTask = { id: 'task-1', title: 'Upload final master' } as TaskView;

function render(ui: ReactElement) {
  return rtlRender(ui, { wrapper: TooltipProvider });
}

function baseProps(overrides: Partial<ToolbarProps> = {}): ToolbarProps {
  return {
    headerMode: 'default',
    setHeaderMode: vi.fn(),
    draftTitle: '',
    setDraftTitle: vi.fn(),
    draftInputRef: createRef(),
    onCreateTask: vi.fn(event => event.preventDefault()),
    createTaskPending: false,
    taskSubviewOptions: [
      { id: 'all', label: 'All', count: 12 },
      { id: 'mine', label: 'Mine', count: 5 },
    ],
    activeTaskSubview: 'all',
    onTaskSubviewChange: vi.fn(),
    isBoardMode: false,
    visibleBoardTaskCount: 12,
    visibleTasks: [selectedTask],
    taskFilterCategories: [],
    onClearFilters: vi.fn(),
    viewMode: 'list',
    onViewModeChange: vi.fn(),
    showCancelledColumn: false,
    onShowCancelledColumnChange: vi.fn(),
    isDesktopTaskLayout: true,
    selectedTask,
    onSelectPreviousTask: vi.fn(),
    onSelectNextTask: vi.fn(),
    canSelectPrevious: false,
    canSelectNext: false,
    ...overrides,
  };
}

function CreateHarness(props: ToolbarProps) {
  const draftInputRef = createRef<HTMLInputElement>();
  const [draftTitle, setDraftTitle] = useState(props.draftTitle);
  const [headerMode, setHeaderMode] = useState(props.headerMode);
  return (
    <TasksPageWorkspaceToolbar
      {...props}
      headerMode={headerMode}
      setHeaderMode={mode => {
        setHeaderMode(mode);
        props.setHeaderMode(mode);
      }}
      draftInputRef={draftInputRef}
      draftTitle={draftTitle}
      setDraftTitle={value => {
        setDraftTitle(value);
        props.setDraftTitle(value);
      }}
    />
  );
}

describe('TasksPageWorkspaceToolbar certificate', () => {
  it('starts create mode from the toolbar New Task control beside the empty-state action', async () => {
    const user = userEvent.setup();
    const props = baseProps({
      taskSubviewOptions: [],
      visibleTasks: [],
      visibleBoardTaskCount: 0,
    });
    const emptyCreate = vi.fn();
    const emptyState = (
      <TableEmptyState
        heading='Your Task List Is Empty'
        action={{ label: 'New Task', onClick: emptyCreate }}
      />
    );
    render(
      <>
        <TasksPageWorkspaceToolbar {...props} />
        {emptyState}
      </>
    );
    expect(screen.getAllByRole('button', { name: 'New Task' })).toHaveLength(2);
    await user.click(
      within(screen.getByTestId('tasks-workspace-subheader')).getByRole(
        'button',
        { name: 'New Task' }
      )
    );
    expect(props.setHeaderMode).toHaveBeenCalledWith('create');
    expect(emptyCreate).not.toHaveBeenCalled();
  });

  it('keeps typed text and focus through a rerender and Escape, then submits', async () => {
    const user = userEvent.setup();
    const props = baseProps({ headerMode: 'create' });
    const { container, rerender } = render(<CreateHarness {...props} />);
    const input = screen.getByRole('textbox', { name: 'New Task Name' });

    await user.type(input, 'Pitch sync supervisor');
    expect(input).toHaveValue('Pitch sync supervisor');
    expect(props.setDraftTitle).toHaveBeenLastCalledWith(
      'Pitch sync supervisor'
    );

    rerender(<CreateHarness {...props} visibleBoardTaskCount={13} />);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('textbox', { name: 'New Task Name' })).toHaveValue(
      'Pitch sync supervisor'
    );

    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(props.onCreateTask).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('cancels create mode and keeps Create disabled while empty or pending', async () => {
    const user = userEvent.setup();
    const props = baseProps({ headerMode: 'create' });
    const { rerender } = render(<TasksPageWorkspaceToolbar {...props} />);

    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.setHeaderMode).toHaveBeenCalledWith('default');

    rerender(
      <TasksPageWorkspaceToolbar
        {...props}
        draftTitle='Update bio'
        createTaskPending
      />
    );
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('shows the task count alone when there are no subviews', async () => {
    const { container } = render(
      <TasksPageWorkspaceToolbar
        {...baseProps({ taskSubviewOptions: [], visibleBoardTaskCount: 1 })}
      />
    );

    expect(
      screen.getByText('1', { selector: '.tabular-nums' })
    ).toBeInTheDocument();
    expect(screen.getByText('Task')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('moves to the next task and disables the unavailable direction', async () => {
    const user = userEvent.setup();
    const props = baseProps({
      canSelectNext: true,
      canSelectPrevious: false,
    });
    const { container } = render(<TasksPageWorkspaceToolbar {...props} />);

    expect(
      screen.getByRole('button', { name: 'Previous Task' })
    ).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next Task' }));
    expect(props.onSelectNextTask).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });
});
