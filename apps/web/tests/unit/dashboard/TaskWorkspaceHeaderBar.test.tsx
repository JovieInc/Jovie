import { fireEvent, render, screen } from '@testing-library/react';
import type { FormEvent, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TaskWorkspaceHeaderBar } from '@/components/features/dashboard/tasks/TaskWorkspaceHeaderBar';

vi.mock('@/components/molecules/filters', () => ({
  TableFilterDropdown: ({
    buttonClassName,
  }: {
    readonly buttonClassName: string;
  }) => (
    <button className={buttonClassName} type='button'>
      Filters
    </button>
  ),
}));

vi.mock('@/components/organisms/table', () => ({
  PageToolbar: ({
    start,
    end,
    endClassName,
  }: {
    readonly start: ReactNode;
    readonly end?: ReactNode;
    readonly endClassName?: string;
  }) => (
    <div>
      <div>{start}</div>
      <div className={endClassName}>{end}</div>
    </div>
  ),
  PageToolbarActionButton: ({
    ariaLabel,
    label,
    onClick,
  }: {
    readonly ariaLabel?: string;
    readonly label: ReactNode;
    readonly onClick?: () => void;
  }) => (
    <button type='button' aria-label={ariaLabel} onClick={onClick}>
      {label}
    </button>
  ),
}));

vi.mock('@/components/organisms/table/molecules/DisplayMenuDropdown', () => ({
  DisplayMenuDropdown: ({
    trigger,
    onViewModeChange,
  }: {
    readonly trigger: ReactNode;
    readonly onViewModeChange?: (viewMode: 'board' | 'list') => void;
  }) => (
    <div>
      {trigger}
      <button type='button' onClick={() => onViewModeChange?.('list')}>
        List View
      </button>
    </div>
  ),
}));

function createBaseProps() {
  return {
    draftTitle: '',
    taskCount: 2,
    onDraftTitleChange: vi.fn(),
    onCancelCreate: vi.fn(),
    onSubmitCreate: vi.fn((event: FormEvent<HTMLFormElement>) =>
      event.preventDefault()
    ),
    createPending: false,
    filterCategories: [],
    onClearFilters: vi.fn(),
    onCreateTask: vi.fn(),
    viewMode: 'board',
    onViewModeChange: vi.fn(),
    showCancelledColumn: false,
    onShowCancelledColumnChange: vi.fn(),
    showTaskNavigation: false,
    canSelectPrevious: false,
    canSelectNext: false,
    onSelectPrevious: vi.fn(),
    onSelectNext: vi.fn(),
  } as const;
}

describe('TaskWorkspaceHeaderBar', () => {
  it('centers compact actions in the Work header slot while saving', () => {
    render(
      <TaskWorkspaceHeaderBar
        {...createBaseProps()}
        mode='create'
        createPending
        draftTitle='Finish release notes'
      />
    );
    for (const name of ['Create', 'Cancel']) {
      const action = screen.getByRole('button', { name });
      expect(action).toHaveClass('h-7', 'min-h-7', 'before:min-h-11');
      expect(action.parentElement).toHaveClass('h-8', 'items-center');
    }
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    expect(screen.getByLabelText('New Task Name')).toHaveClass('h-7');
  });

  it('renders a flat default shell with task actions', () => {
    render(<TaskWorkspaceHeaderBar {...createBaseProps()} mode='default' />);

    const subheader = screen.getByTestId('tasks-workspace-subheader');
    expect(subheader).not.toHaveClass('border-b');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('2 Open Tasks')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveClass(
      'h-7',
      'min-h-7',
      'w-7'
    );
    expect(
      screen.getByRole('button', { name: 'Display Options' })
    ).toBeInTheDocument();
  });

  it('emits display mode changes from the display menu trigger', () => {
    const props = createBaseProps();

    render(<TaskWorkspaceHeaderBar {...props} mode='default' />);

    fireEvent.click(screen.getByRole('button', { name: 'List View' }));

    expect(props.onViewModeChange).toHaveBeenCalledWith('list');
  });

  it('renders create mode controls and submits the draft form', () => {
    const props = createBaseProps();

    render(
      <TaskWorkspaceHeaderBar
        {...props}
        mode='create'
        draftTitle='Draft release plan'
      />
    );

    expect(screen.getByLabelText('New Task Name')).toHaveValue(
      'Draft release plan'
    );
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    fireEvent.submit(screen.getByLabelText('New Task Name').closest('form')!);
    expect(props.onSubmitCreate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onCancelCreate).toHaveBeenCalledTimes(1);
  });
});
