import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useRef, useState } from 'react';
import { TasksPageWorkspaceToolbar } from './TasksPageWorkspaceToolbar';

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
        visibleTasks={[]}
        taskFilterCategories={[]}
        onClearFilters={() => {}}
        viewMode='list'
        onViewModeChange={() => {}}
        showCancelledColumn={false}
        onShowCancelledColumnChange={() => {}}
        isDesktopTaskLayout
        selectedTask={null}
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
  parameters: { layout: 'centered' },
} satisfies Meta<typeof TasksPageWorkspaceToolbar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => <TasksPageWorkspaceToolbarStory />,
};
