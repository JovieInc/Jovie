import '../../../../styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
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
import { createDemoEightyOpenTasks } from '@/lib/tasks/fixtures/task-sections';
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
    Story => {
      const client = createDashboardQueryClient();
      client.setQueryData(
        queryKeys.tasks.list(DASHBOARD_FIXTURE_PROFILE_ID, { limit: 100 }),
        { tasks: createDemoEightyOpenTasks().map(withSpec), nextCursor: null }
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

/** Eighty open tasks, inside the real app shell. */
export const EightyOpen: StoryObj<typeof meta> = {};
