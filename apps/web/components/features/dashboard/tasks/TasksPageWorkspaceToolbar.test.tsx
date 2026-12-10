import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TasksPageWorkspaceToolbar } from './TasksPageWorkspaceToolbar';

vi.mock('@/components/atoms/AppSegmentControl', () => ({
  AppSegmentControl: () => <div role='tablist'>Task subviews</div>,
}));

vi.mock('@/components/molecules/filters', () => ({
  TableFilterDropdown: () => <button type='button'>Filter</button>,
}));

vi.mock('@/components/organisms/table/molecules/DisplayMenuDropdown', () => ({
  DisplayMenuDropdown: ({ trigger }: { trigger: React.ReactNode }) => trigger,
}));

vi.mock('@/components/organisms/table', () => ({
  PageToolbar: ({
    start,
    end,
    'data-testid': testId,
  }: {
    start: React.ReactNode;
    end?: React.ReactNode;
    'data-testid'?: string;
  }) => (
    <div data-testid={testId}>
      {start}
      {end}
    </div>
  ),
  PageToolbarActionButton: ({
    label,
    onClick,
    disabled,
  }: {
    label: string;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type='button' onClick={onClick} disabled={disabled}>
      {label}
    </button>
  ),
}));

const baseProps = {
  headerMode: 'default' as const,
  setHeaderMode: vi.fn(),
  draftTitle: '',
  setDraftTitle: vi.fn(),
  draftInputRef: createRef<HTMLInputElement>(),
  onCreateTask: vi.fn(),
  createTaskPending: false,
  taskSubviewOptions: [{ id: 'all' as const, label: 'All', count: 3 }],
  activeTaskSubview: 'all' as const,
  onTaskSubviewChange: vi.fn(),
  isBoardMode: false,
  visibleBoardTaskCount: 0,
  visibleTasks: [],
  taskFilterCategories: [],
  onClearFilters: vi.fn(),
  viewMode: 'list' as const,
  onViewModeChange: vi.fn(),
  showCancelledColumn: false,
  onShowCancelledColumnChange: vi.fn(),
  isDesktopTaskLayout: true,
  selectedTask: null,
  onSelectPreviousTask: vi.fn(),
  onSelectNextTask: vi.fn(),
  canSelectPrevious: false,
  canSelectNext: false,
};

describe('TasksPageWorkspaceToolbar', () => {
  it('renders the canonical workspace subheader row', () => {
    render(<TasksPageWorkspaceToolbar {...baseProps} />);
    expect(screen.getByTestId('tasks-workspace-subheader')).toBeInTheDocument();
  });
});
