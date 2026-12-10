import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ComponentProps, useRef, useState } from 'react';
import type { TaskView } from '@/lib/tasks/types';
import { TasksPageWorkspaceToolbar } from './TasksPageWorkspaceToolbar';

type ToolbarProps = ComponentProps<typeof TasksPageWorkspaceToolbar>;

const selectedTask = {
  id: 'task-1',
  title: 'Upload final master',
} as TaskView;

const BASE_ARGS: ToolbarProps = {
  headerMode: 'default',
  setHeaderMode: () => {},
  draftTitle: '',
  setDraftTitle: () => {},
  draftInputRef: { current: null },
  onCreateTask: event => event.preventDefault(),
  createTaskPending: false,
  taskSubviewOptions: [
    { id: 'all', label: 'All', count: 12 },
    { id: 'mine', label: 'Mine', count: 5 },
    { id: 'jovie', label: 'Jovie', count: 7 },
  ],
  activeTaskSubview: 'all',
  onTaskSubviewChange: () => {},
  isBoardMode: false,
  visibleBoardTaskCount: 12,
  visibleTasks: [{ ...selectedTask }],
  taskFilterCategories: [],
  onClearFilters: () => {},
  viewMode: 'list',
  onViewModeChange: () => {},
  showCancelledColumn: false,
  onShowCancelledColumnChange: () => {},
  isDesktopTaskLayout: true,
  selectedTask,
  onSelectPreviousTask: () => {},
  onSelectNextTask: () => {},
  canSelectPrevious: false,
  canSelectNext: false,
};

function CreateModeHarness(args: ToolbarProps) {
  const draftInputRef = useRef<HTMLInputElement>(null);
  const [draftTitle, setDraftTitle] = useState(args.draftTitle);
  return (
    <TasksPageWorkspaceToolbar
      {...args}
      draftInputRef={draftInputRef}
      draftTitle={draftTitle}
      setDraftTitle={setDraftTitle}
    />
  );
}

const meta = {
  title: 'Features/Dashboard/Tasks/TasksPageWorkspaceToolbar/States',
  component: TasksPageWorkspaceToolbar,
  parameters: { layout: 'padded' },
  args: BASE_ARGS,
} satisfies Meta<typeof TasksPageWorkspaceToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptySubviews: Story = {
  args: { taskSubviewOptions: [], visibleTasks: [], visibleBoardTaskCount: 0 },
};

export const PartialNavigation: Story = {
  args: {
    viewMode: 'list',
    selectedTask,
    canSelectPrevious: false,
    canSelectNext: true,
  },
};

export const LongContentDraftTitle: Story = {
  args: {
    headerMode: 'create',
    draftTitle:
      'Draft the press release for the summer single, update the artist bio and pitch the sync supervisor before Friday',
  },
  render: CreateModeHarness,
};

export const PendingCreate: Story = {
  args: {
    headerMode: 'create',
    draftTitle: 'Update bio',
    createTaskPending: true,
  },
  render: CreateModeHarness,
};

export const RtlArabicSubviews: Story = {
  args: {
    taskSubviewOptions: [
      { id: 'all', label: 'الكل', count: 12 },
      { id: 'mine', label: 'مهامي', count: 5 },
      { id: 'jovie', label: 'جوفي', count: 7 },
    ],
  },
  decorators: [
    function RtlDirection(StoryComponent) {
      return (
        <div dir='rtl' lang='ar'>
          <StoryComponent />
        </div>
      );
    },
  ],
};
