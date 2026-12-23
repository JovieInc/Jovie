import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TaskWorkspaceHeaderBar } from '@/components/features/dashboard/tasks/TaskWorkspaceHeaderBar';

const WEB_ROOT = join(__dirname, '../../..');

function readSource(relativePath: string): string {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

vi.mock('@jovie/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@jovie/ui')>()),
  Button: ({
    children,
    ...props
  }: ComponentProps<'button'> & { readonly children: ReactNode }) => (
    <button type='button' {...props}>
      {children}
    </button>
  ),
  Input: ({ value, onChange, ...props }: ComponentProps<'input'>) => (
    <input value={value} onChange={onChange} {...props} />
  ),
}));

vi.mock('@/components/molecules/filters', () => ({
  TableFilterDropdown: () => <button type='button'>Filters</button>,
}));

vi.mock('@/components/organisms/table', () => ({
  PageToolbar: ({
    start,
    end,
  }: {
    readonly start: ReactNode;
    readonly end?: ReactNode;
  }) => (
    <div>
      <div>{start}</div>
      <div>{end}</div>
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
  it('keeps Tasks toolbar and filter controls at 28px on desktop', () => {
    const headerSource = readSource(
      'components/features/dashboard/tasks/TaskWorkspaceHeaderBar.tsx'
    );

    expect(headerSource).toContain('sm:before:h-7 sm:before:min-w-0');
    expect(headerSource).toContain(
      'const TASK_TOOLBAR_ICON_BUTTON_CLASSNAME = cn('
    );
    expect(headerSource).toContain("'h-7 w-7 px-0'");
    expect(headerSource).toContain("'sm:before:w-7'");
    expect(headerSource).toContain("'h-7 px-2.5'");
    expect(headerSource).toContain("'h-7 max-w-lg min-w-0'");
    expect(headerSource).not.toMatch(/(?<![\w-])h-8(?![\w-])/);
    expect(headerSource).toContain(
      'buttonClassName={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}'
    );
  });

  it('renders a flat default shell with the page name and task actions', () => {
    render(<TaskWorkspaceHeaderBar {...createBaseProps()} mode='default' />);

    const subheader = screen.getByTestId('tasks-workspace-subheader');
    expect(subheader).not.toHaveClass('border-b');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('Tasks')).toBeInTheDocument();
    expect(screen.getByText('2 open')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Display Options' })
    ).toBeInTheDocument();
  });

  it('drops the open count when nothing is open', () => {
    render(
      <TaskWorkspaceHeaderBar
        {...createBaseProps()}
        mode='default'
        taskCount={0}
      />
    );

    expect(screen.getByText('Tasks')).toBeInTheDocument();
    expect(screen.queryByText(/open$/)).not.toBeInTheDocument();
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
