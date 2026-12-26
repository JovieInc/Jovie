import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { createDemoTask } from '@/lib/tasks/fixtures/task-sections';
import { useTaskCompletion } from '../dashboard/tasks/useTaskCompletion';
import { HomeCatalogOverview } from './HomeCatalogOverview';
import {
  HOME_CATALOG_FIXTURE,
  HOME_CATALOG_LEAD_ONLY_FIXTURE,
} from './home-catalog.fixtures';

/** Rendered states of Home for an artist with a catalog and nothing planned. */
const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Catalog Overview/States',
  component: HomeCatalogOverview,
  parameters: { layout: 'fullscreen' },
  args: { catalog: HOME_CATALOG_FIXTURE },
} satisfies Meta<typeof HomeCatalogOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

const withShell: Decorator = function WithShell(Story) {
  return (
    <div className='flex min-h-screen flex-col bg-(--app-shell-content-surface) px-4 py-5'>
      <Story />
    </div>
  );
};

/** Default: most opened release, open tasks, Jovie's work, 30-day numbers. */
export const Default: Story = { decorators: [withShell] };

/** Empty: no tasks and no numbers, so only the release and ask box show. */
export const EmptyGroups: Story = {
  decorators: [withShell],
  args: { catalog: HOME_CATALOG_LEAD_ONLY_FIXTURE },
};

/** Long content: long titles truncate on one line and never push numbers. */
export const LongContent: Story = {
  decorators: [withShell],
  args: {
    catalog: {
      ...HOME_CATALOG_FIXTURE,
      lead: {
        ...HOME_CATALOG_FIXTURE.lead,
        title:
          'Night Ferry (Extended Live Recording From The Copenhagen Harbour Session)',
      },
      waiting: [
        {
          id: 'long',
          title:
            'Pick a cover for the live video of Night Ferry recorded at the harbour session last spring',
          detail: 'Tomorrow',
        },
      ],
    },
  },
};

/** Right-to-left: the same Home in an Arabic document. */
export const RtlDocument: Story = {
  decorators: [
    function WithRtlShell(Story) {
      return (
        <div
          dir='rtl'
          lang='ar'
          className='flex min-h-screen flex-col bg-(--app-shell-content-surface) px-4 py-5'
        >
          <Story />
        </div>
      );
    },
  ],
};

export const FinishWaitingTask: Story = {
  decorators: [withShell],
  render: function WaitingTasks({ catalog }) {
    const [tasks, setTasks] = useState(() =>
      catalog.waiting.map(row =>
        createDemoTask({ id: row.id, title: row.title, status: 'todo' })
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
    const waiting = completion
      .project(tasks)
      .filter(task => task.status === 'todo')
      .map(task => ({ id: task.id, title: task.title, task }));
    return (
      <HomeCatalogOverview catalog={{ ...catalog, waiting, completion }} />
    );
  },
};
