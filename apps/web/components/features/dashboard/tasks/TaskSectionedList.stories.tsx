import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ComponentProps, useState } from 'react';
import {
  createDemoBusyTasks,
  createDemoManyYours,
  DEMO_JOVIE,
  DEMO_PITCH_TASK,
  DEMO_TASKS_NOW,
} from '@/lib/tasks/fixtures/task-sections';
import { buildTaskSections } from '@/lib/tasks/task-sections';
import { TaskSectionedList } from './TaskSectionedList';
import { useTaskCompletion } from './useTaskCompletion';

type ListProps = ComponentProps<typeof TaskSectionedList>;

function StatefulList(args: ListProps) {
  const [selectedTaskId, setSelectedTaskId] = useState(args.selectedTaskId);
  const [showAllYours, setShowAllYours] = useState(args.showAllYours);
  const [showDone, setShowDone] = useState(args.showDone);
  const [openReleaseIds, setOpenReleaseIds] = useState(args.openReleaseIds);
  return (
    <div className='w-155 max-w-full'>
      <TaskSectionedList
        {...args}
        selectedTaskId={selectedTaskId}
        onOpenTask={task => setSelectedTaskId(task.id)}
        showAllYours={showAllYours}
        onShowAllYours={() => setShowAllYours(true)}
        showDone={showDone}
        onToggleDone={() => setShowDone(current => !current)}
        openReleaseIds={openReleaseIds}
        onToggleRelease={releaseId =>
          setOpenReleaseIds(current => {
            const next = new Set(current);
            if (next.has(releaseId)) next.delete(releaseId);
            else next.add(releaseId);
            return next;
          })
        }
      />
    </div>
  );
}

const meta = {
  title: 'Features/Dashboard/Tasks/TaskSectionedList',
  component: TaskSectionedList,
  parameters: {
    layout: 'padded',
    jovie: {
      uncoveredProps: [
        'onOpenTask',
        'renderActions',
        'onShowAllYours',
        'onToggleRelease',
        'onToggleDone',
        'className',
      ],
    },
  },
  args: {
    sections: buildTaskSections(createDemoBusyTasks(), DEMO_TASKS_NOW),
    selectedTaskId: null,
    onOpenTask: () => undefined,
    showAllYours: false,
    onShowAllYours: () => undefined,
    openReleaseIds: new Set<string>(),
    onToggleRelease: () => undefined,
    showDone: false,
    onToggleDone: () => undefined,
    now: DEMO_TASKS_NOW,
  },
  render: StatefulList,
} satisfies Meta<typeof TaskSectionedList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Busy desk: this week's work, three old releases folded, 41 done. */
export const BusyWithOldReleases: Story = {};

/** One task: a single row under Yours. */
export const OneTask: Story = {
  args: {
    sections: buildTaskSections([DEMO_PITCH_TASK], DEMO_TASKS_NOW),
  },
};

/** Partial: only Jovie is doing anything. */
export const PartialJovieOnly: Story = {
  args: { sections: buildTaskSections(DEMO_JOVIE, DEMO_TASKS_NOW) },
};

/** Long list: Yours caps at 8 with Show all. */
export const LongYoursCapped: Story = {
  args: {
    sections: buildTaskSections(createDemoManyYours(60), DEMO_TASKS_NOW),
  },
};

/** Expanded: an old release opened and the done list shown. */
export const ExpandedOldReleaseAndDone: Story = {
  args: {
    openReleaseIds: new Set(['release-paper-satellites']),
    showDone: true,
  },
};

/** Interactive, including multiple clocks and Undo before the save settles. */
export const FinishTasks: Story = {
  render: function FinishTasks(args) {
    const [tasks, setTasks] = useState(() =>
      createDemoBusyTasks().filter(
        task => task.assigneeKind === 'human' && task.status !== 'done'
      )
    );
    const completion = useTaskCompletion(
      async ({ taskId, data }) => {
        const task = tasks.find(row => row.id === taskId);
        if (!task) throw new Error('Missing task');
        const saved = {
          ...task,
          status: data.status,
          mutationVersion: (data.expectedMutationVersion ?? 0) + 1,
        };
        setTasks(rows => rows.map(row => (row.id === taskId ? saved : row)));
        return saved;
      },
      () => undefined,
      tasks
    );
    return (
      <StatefulList
        {...args}
        completion={completion}
        sections={buildTaskSections(completion.project(tasks), DEMO_TASKS_NOW)}
      />
    );
  },
};
