import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import type { TaskView } from '@/lib/tasks/types';
import { TaskLineRow, TaskListRow } from './TaskListRow';
import { useTaskCompletion } from './useTaskCompletion';

const baseTask: TaskView = {
  id: 'task-state-1',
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

const meta = {
  title: 'Features/Dashboard/Tasks/TaskListRow/States',
  component: TaskListRow,
  parameters: {
    layout: 'padded',
    jovie: { uncoveredProps: ['onOpenRelease', 'actionSlot'] },
  },
  args: {
    task: baseTask,
    artistName: 'Mira Vale',
    onOpenRelease: () => undefined,
  },
} satisfies Meta<typeof TaskListRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a task with no release, due date or category attached. */
export const EmptyNoRelease: Story = {
  args: { task: { ...baseTask, releaseId: null, releaseTitle: null } },
};

/** Partial: the title and due state hidden because a detail pane shows them. */
export const PartialHiddenTitleAndDue: Story = {
  args: { hideTitle: true, hideDue: true, showAssignee: false },
};

/** Long content: a title and release name far wider than the row. */
export const LongContentTitle: Story = {
  args: {
    task: {
      ...baseTask,
      title:
        'Upload the final master, the instrumental, the stems and the artwork to every distributor before the pitch deadline',
      releaseTitle:
        'A Release Whose Title Is Much Too Long To Fit Beside The Task Metadata',
    },
  },
};

/** Rtl: an Arabic title inside a right-to-left container. */
export const RtlTitle: Story = {
  args: { task: { ...baseTask, title: 'رفع النسخة النهائية إلى الموزع' } },
  decorators: [
    function RtlFrame(Story) {
      return (
        <div dir='rtl'>
          <Story />
        </div>
      );
    },
  ],
};

/** Waiting for the versioned save, with Undo still available. */
export const PendingCompletion: Story = {
  render: () => (
    <TaskLineRow
      task={baseTask}
      variant='yours'
      onOpen={() => undefined}
      completion={{
        finish: () => undefined,
        project: rows => rows,
        pending: new Map([
          [
            baseTask.id,
            {
              task: baseTask,
              index: 0,
              phase: 'available',
              pause: () => undefined,
              undo: () => undefined,
            },
          ],
        ]),
      }}
    />
  ),
};

/** A rejected save restores the ring and reports the existing failure. */
export const OfflineCompletion: Story = {
  render: function OfflineCompletion() {
    const [failed, setFailed] = useState(false);
    const completion = useTaskCompletion(
      async () => {
        throw new Error('Offline');
      },
      () => setFailed(true),
      [baseTask]
    );
    return (
      <>
        <TaskLineRow
          task={baseTask}
          variant='yours'
          completion={completion}
          onOpen={() => undefined}
        />
        {failed && <p role='alert'>Couldn&apos;t update task</p>}
      </>
    );
  },
};

/** An approval cannot be completed from a task ring. */
export const RestrictedApproval: Story = {
  render: () => (
    <TaskLineRow
      task={{ ...baseTask, agentStatus: 'awaiting_review' }}
      variant='yours'
      onOpen={() => undefined}
      completion={{
        finish: () => undefined,
        project: rows => rows,
        pending: new Map(),
      }}
    />
  ),
};
