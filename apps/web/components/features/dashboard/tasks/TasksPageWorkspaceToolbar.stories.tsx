import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useRef, useState } from 'react';
import type { TaskView } from '@/lib/tasks/types';
import { TasksPageWorkspaceToolbar } from './TasksPageWorkspaceToolbar';

const selectedTask = { id: 'task-1', title: 'Upload final master' } as TaskView;

function TasksPageWorkspaceToolbarStory() {
  const draftInputRef = useRef<HTMLInputElement>(null);
  const [headerMode, setHeaderMode] = useState<'default' | 'create'>('default');
  const [draftTitle, setDraftTitle] = useState('');

  return (
    <div className='max-w-3xl border border-border-subtle bg-surface-canvas p-4'>
      <TasksPageWorkspaceToolbar
        headerMode={headerMode}
        setHeaderMode={setHeaderMode}
        draftTitle={draftTitle}
        setDraftTitle={setDraftTitle}
        draftInputRef={draftInputRef}
        onCreateTask={event => {
          event.preventDefault();
        }}
        createTaskPending={false}
        taskSubviewOptions={[
          { id: 'all', label: 'All', count: 6 },
          { id: 'mine', label: 'Mine', count: 2 },
          { id: 'jovie', label: 'Jovie', count: 1 },
        ]}
        activeTaskSubview='all'
        onTaskSubviewChange={() => {}}
        isBoardMode={false}
        visibleBoardTaskCount={0}
        visibleTasks={[selectedTask]}
        taskFilterCategories={[]}
        onClearFilters={() => {}}
        viewMode='list'
        onViewModeChange={() => {}}
        showCancelledColumn={false}
        onShowCancelledColumnChange={() => {}}
        isDesktopTaskLayout
        selectedTask={selectedTask}
        onSelectPreviousTask={() => {}}
        onSelectNextTask={() => {}}
        canSelectPrevious={false}
        canSelectNext={false}
      />
    </div>
  );
}

const meta = {
  title: 'Features/Dashboard/Tasks/TasksPageWorkspaceToolbar',
  component: TasksPageWorkspaceToolbar,
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: [
        'headerMode',
        'setHeaderMode',
        'draftTitle',
        'setDraftTitle',
        'draftInputRef',
        'onCreateTask',
        'createTaskPending',
        'taskSubviewOptions',
        'activeTaskSubview',
        'onTaskSubviewChange',
        'visibleBoardTaskCount',
        'visibleTasks',
        'taskFilterCategories',
        'onClearFilters',
        'viewMode',
        'onViewModeChange',
        'showCancelledColumn',
        'onShowCancelledColumnChange',
      ],
    },
  },
} satisfies Meta<typeof TasksPageWorkspaceToolbar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {} as Story['args'],
  render: () => <TasksPageWorkspaceToolbarStory />,
};
