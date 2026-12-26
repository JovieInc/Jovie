import { TooltipProvider } from '@jovie/ui';
import { render as rtlRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, type ReactElement, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TableEmptyState } from '@/components/organisms/table';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TaskWorkspaceHeaderBar } from './TaskWorkspaceHeaderBar';

type HeaderBarProps = ComponentProps<typeof TaskWorkspaceHeaderBar>;

function render(ui: ReactElement) {
  return rtlRender(ui, { wrapper: TooltipProvider });
}

function baseProps(overrides: Partial<HeaderBarProps> = {}): HeaderBarProps {
  return {
    mode: 'default',
    draftTitle: '',
    taskCount: 12,
    onDraftTitleChange: vi.fn(),
    onCancelCreate: vi.fn(),
    onSubmitCreate: vi.fn(event => event.preventDefault()),
    createPending: false,
    filterCategories: [],
    onClearFilters: vi.fn(),
    onCreateTask: vi.fn(),
    viewMode: 'board',
    onViewModeChange: vi.fn(),
    showCancelledColumn: false,
    onShowCancelledColumnChange: vi.fn(),
    ...overrides,
  };
}

function CreateHarness(props: HeaderBarProps) {
  const [draftTitle, setDraftTitle] = useState('');
  return (
    <TaskWorkspaceHeaderBar
      {...props}
      draftTitle={draftTitle}
      onDraftTitleChange={value => {
        setDraftTitle(value);
        props.onDraftTitleChange(value);
      }}
    />
  );
}

describe('TaskWorkspaceHeaderBar certificate', () => {
  it('reads the new server count with the correct singular', () => {
    const { rerender } = render(
      <TaskWorkspaceHeaderBar {...baseProps({ taskCount: 2 })} />
    );
    expect(screen.getByText('2 Open Tasks')).toBeVisible();
    rerender(<TaskWorkspaceHeaderBar {...baseProps({ taskCount: 1 })} />);
    expect(screen.getByText('1 Open Task')).toBeVisible();
    expect(screen.queryByText('2 Open Tasks')).toBeNull();
  });
  it('keeps task creation scoped to the toolbar beside the real empty-state action', async () => {
    const user = userEvent.setup();
    const props = baseProps({ taskCount: 0 });
    const emptyCreate = vi.fn();
    const emptyState = (
      <TableEmptyState
        heading='Your Task List Is Empty'
        action={{ label: 'New Task', onClick: emptyCreate }}
      />
    );
    const { rerender } = render(
      <>
        <TaskWorkspaceHeaderBar {...props} />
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
    expect(props.onCreateTask).toHaveBeenCalledOnce();
    rerender(
      <>
        <CreateHarness {...props} mode='create' />
        {emptyState}
      </>
    );
    const toolbar = within(screen.getByTestId('tasks-workspace-subheader'));
    await user.type(
      toolbar.getByRole('textbox', { name: 'New Task Name' }),
      'Run-owned paid task'
    );
    await user.click(toolbar.getByRole('button', { name: 'Create' }));
    expect(props.onDraftTitleChange).toHaveBeenLastCalledWith(
      'Run-owned paid task'
    );
    expect(props.onSubmitCreate).toHaveBeenCalledOnce();
    expect(emptyCreate).not.toHaveBeenCalled();
  });

  it('starts a new task from the default toolbar and stays axe-clean', async () => {
    const user = userEvent.setup();
    const props = baseProps();
    const { container } = render(<TaskWorkspaceHeaderBar {...props} />);

    await user.click(screen.getByRole('button', { name: /New Task/ }));
    expect(props.onCreateTask).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('focuses the draft field only when create mode starts', () => {
    const props = baseProps();
    const { rerender } = render(<TaskWorkspaceHeaderBar {...props} />);
    expect(document.activeElement).toBe(document.body);

    rerender(<TaskWorkspaceHeaderBar {...props} mode='create' />);
    expect(
      screen.getByRole('textbox', { name: 'New Task Name' })
    ).toHaveFocus();
  });

  it('keeps typed text and focus through a rerender and Escape, then submits', async () => {
    const user = userEvent.setup();
    const props = baseProps({ mode: 'create' });
    const { container, rerender } = render(<CreateHarness {...props} />);
    const input = screen.getByRole('textbox', { name: 'New Task Name' });

    await user.type(input, 'Pitch sync supervisor');
    expect(input).toHaveValue('Pitch sync supervisor');
    expect(props.onDraftTitleChange).toHaveBeenLastCalledWith(
      'Pitch sync supervisor'
    );

    rerender(<CreateHarness {...props} taskCount={13} />);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('textbox', { name: 'New Task Name' })).toHaveValue(
      'Pitch sync supervisor'
    );
    expect(
      screen.getByRole('textbox', { name: 'New Task Name' })
    ).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(props.onSubmitCreate).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('cancels create mode and keeps Create disabled while empty or pending', async () => {
    const user = userEvent.setup();
    const props = baseProps({ mode: 'create' });
    const { rerender } = render(<TaskWorkspaceHeaderBar {...props} />);

    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onCancelCreate).toHaveBeenCalledTimes(1);

    rerender(
      <TaskWorkspaceHeaderBar
        {...props}
        draftTitle='Update bio'
        createPending
      />
    );
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('shows the open task count without assignee tabs', async () => {
    const { container } = render(
      <TaskWorkspaceHeaderBar {...baseProps({ taskCount: 1 })} />
    );

    expect(screen.getByText('1 Open Task')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('moves to the next task and disables the unavailable direction', async () => {
    const user = userEvent.setup();
    const props = baseProps({
      showTaskNavigation: true,
      canSelectNext: true,
      onSelectNext: vi.fn(),
      onSelectPrevious: vi.fn(),
    });
    const { container } = render(<TaskWorkspaceHeaderBar {...props} />);

    expect(
      screen.getByRole('button', { name: 'Previous Task' })
    ).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next Task' }));
    expect(props.onSelectNext).toHaveBeenCalledTimes(1);
    expect(props.onSelectPrevious).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
});
