import '../../../../styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  createDashboardQueryClient,
  DASHBOARD_FIXTURE_PROFILE_ID,
  DashboardStoryProviders,
} from '@/.storybook/dashboard-fixtures';
import { withSignedInSession } from '@/.storybook/signed-in-session';
import { DashboardHeader } from '@/components/features/dashboard/organisms/DashboardHeader';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { UnifiedSidebar } from '@/components/organisms/UnifiedSidebar';
import { APP_ROUTES } from '@/constants/routes';
import { ShellSidebarOverrideProvider } from '@/contexts/ShellSidebarOverrideContext';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { AppFlagProvider } from '@/lib/flags/client';
import { APP_FLAG_DEFAULTS } from '@/lib/flags/contracts';
import { queryKeys } from '@/lib/queries';
import {
  createDemoEightyOpenTasks,
  createDemoManyYours,
  createDemoTask,
  DEMO_PITCH_TASK,
  DEMO_YOURS,
} from '@/lib/tasks/fixtures/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { TasksPageClient } from './TasksPageClient';

/** The pitch task carries a written spec, so the document has a body. */
function withSpec(task: TaskView): TaskView {
  if (task.id !== 'yours-pitch') return task;
  return {
    ...task,
    description:
      'Goes to playlist editors with the launch on 16 January. Approve it as is, or change the words and Jovie resends the draft.\n\nKeep it under 500 characters. Name the two closest artists, not five.',
  };
}

const meta = {
  title: 'Features/Dashboard/Tasks/TasksInShell',
  component: TasksPageClient,
  parameters: {
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: APP_ROUTES.TASKS } },
  },
  decorators: [
    withSignedInSession,
    (Story, context) => {
      const seeded =
        (context.parameters.tasks as readonly TaskView[] | undefined) ??
        createDemoEightyOpenTasks();
      const client = createDashboardQueryClient();
      client.setQueryData(
        queryKeys.tasks.list(DASHBOARD_FIXTURE_PROFILE_ID, { limit: 100 }),
        { tasks: seeded.map(withSpec), nextCursor: null }
      );
      client.setQueryData(queryKeys.chat.conversations(), []);
      return (
        <AppFlagProvider initialFlags={APP_FLAG_DEFAULTS}>
          <DashboardStoryProviders queryClient={client}>
            <TooltipProvider>
              <SidebarProvider defaultOpen>
                <JovieAuthValuesProvider>
                  <ShellSidebarOverrideProvider>
                    <div className='h-screen w-screen'>
                      <AppShellFrame
                        sidebar={
                          <UnifiedSidebar section='dashboard' variant='jovie' />
                        }
                        header={
                          <DashboardHeader breadcrumbs={[{ label: 'Tasks' }]} />
                        }
                        main={
                          <div className='relative min-h-0 flex-1'>
                            <Story />
                          </div>
                        }
                      />
                    </div>
                  </ShellSidebarOverrideProvider>
                </JovieAuthValuesProvider>
              </SidebarProvider>
            </TooltipProvider>
          </DashboardStoryProviders>
        </AppFlagProvider>
      );
    },
  ],
} satisfies Meta<typeof TasksPageClient>;

export default meta;

/** Eighty open tasks in the real app shell: the first opens on its own. */
export const EightyOpen: StoryObj<typeof meta> = {};

/** Opens one task the way an artist does, then checks the sidebar index. */
async function openTaskInShell(canvasElement: HTMLElement, taskId: string) {
  const canvas = within(canvasElement);
  const row = await canvas.findByTestId(`task-line-row-${taskId}`);
  const [openButton] = within(row).getAllByRole('button');
  if (!openButton) throw new Error(`Task row ${taskId} has no button`);
  await userEvent.click(openButton);
  await expect(
    await canvas.findByTestId('tasks-contextual-index')
  ).toBeVisible();
}

/** The First Frost pitch open: the list moves into the sidebar beside the icons. */
export const PitchOpen: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    await openTaskInShell(canvasElement, DEMO_PITCH_TASK.id);
  },
};

/** No tasks: the sidebar keeps its search and says so; the page shows the empty state. */
export const NoTasks: StoryObj<typeof meta> = {
  parameters: { tasks: [] },
};

/** One task open: the sidebar index holds a single row. */
export const OneTaskOpen: StoryObj<typeof meta> = {
  parameters: { tasks: [DEMO_PITCH_TASK] },
  play: async ({ canvasElement }) => {
    await openTaskInShell(canvasElement, DEMO_PITCH_TASK.id);
  },
};

/** Eight tasks with one open. */
export const EightTasksOpen: StoryObj<typeof meta> = {
  parameters: { tasks: createDemoManyYours(8) },
  play: async ({ canvasElement }) => {
    await openTaskInShell(canvasElement, 'many-3');
  },
};

/** Sixty tasks with one open: Yours stops at 8 with Show all in the index. */
export const SixtyTasksOpen: StoryObj<typeof meta> = {
  parameters: { tasks: createDemoManyYours(60) },
  play: async ({ canvasElement }) => {
    await openTaskInShell(canvasElement, 'many-5');
  },
};

const LONG_TITLE_TASK = createDemoTask({
  id: 'long-title',
  title:
    'Confirm the Copenhagen set time with the promoter, the sound engineer, the lighting crew and the support act before the poster goes to print next week',
  releaseTitle: 'Night Ferry (Live)',
  releaseId: 'release-night-ferry-live',
  dueAt: new Date('2027-01-12T12:00:00.000Z'),
});

/** A very long title open: one line in the index, wrapped in the document. */
export const LongTitleOpen: StoryObj<typeof meta> = {
  parameters: { tasks: [LONG_TITLE_TASK, ...DEMO_YOURS.slice(1)] },
  play: async ({ canvasElement }) => {
    await openTaskInShell(canvasElement, LONG_TITLE_TASK.id);
  },
};
