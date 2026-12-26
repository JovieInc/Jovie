import '../../styles/system-b-app.css';
import { Button, TooltipProvider } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { withSignedInSession } from '@/.storybook/signed-in-session';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { DashboardHeader } from '@/components/features/dashboard/organisms/DashboardHeader';
import { NEW_CHAT_LABEL } from '@/components/jovie/chat-history-switcher';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { UnifiedSidebar } from '@/components/organisms/UnifiedSidebar';
import { unifiedSidebarStoryData } from '@/components/organisms/UnifiedSidebar.fixture';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { ShellSidebarOverrideProvider } from '@/contexts/ShellSidebarOverrideContext';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { AppFlagProvider } from '@/lib/flags/client';
import { APP_FLAG_DEFAULTS } from '@/lib/flags/contracts';
import { queryKeys } from '@/lib/queries/keys';
import { useChatSidebarIndex } from './ChatSidebarIndex';

const artist = {
  ...unifiedSidebarStoryData.creatorProfiles[0],
  displayName: 'Mira Vale',
  username: 'miravale',
  usernameNormalized: 'miravale',
};
const data = {
  ...unifiedSidebarStoryData,
  selectedProfile: artist,
  creatorProfiles: [artist],
};
const titles = [
  'Release week checklist',
  'Tour budget',
  'Artwork notes',
  'Press kit edits',
  'Acoustic session',
  'Merch ideas',
  'Venue shortlist',
  'Mix feedback',
  'Newsletter draft',
];
function ChatFrame({ saved }: { readonly saved: boolean }) {
  useChatSidebarIndex(saved ? '0' : null);
  return (
    <AppShellFrame
      sidebar={<UnifiedSidebar section='dashboard' variant='jovie' />}
      header={
        <DashboardHeader
          breadcrumbs={[{ label: saved ? titles[0] : 'Chat' }]}
          action={
            <Button variant='ghost' size='sm'>
              {NEW_CHAT_LABEL}
            </Button>
          }
        />
      }
      main={
        <div className='mx-auto flex h-full max-w-xl flex-col gap-6 px-6 py-12 text-sm text-primary-token'>
          {saved ? (
            <>
              <p className='self-end rounded-2xl bg-surface-2 px-4 py-2'>
                What should I do before Friday’s release?
              </p>
              <p>
                Start with the release link. Check that it opens on your phone,
                then add it to your profile and send it to your mailing list.
              </p>
            </>
          ) : (
            <h2 className='m-auto text-2xl'>Just ask</h2>
          )}
          <div className='mt-auto rounded-2xl bg-surface-2 p-4 text-secondary-token'>
            Ask anything
          </div>
        </div>
      }
    />
  );
}
function Fixture({
  saved,
  empty,
}: {
  readonly saved: boolean;
  readonly empty: boolean;
}) {
  const [client] = useState(() => {
    const cache = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    cache.setQueryData(
      queryKeys.chat.conversations(),
      empty
        ? []
        : titles.map((title, i) => ({
            id: String(i),
            title,
            updatedAt: new Date(
              Date.now() - (i < 2 ? 0 : i * 86400000)
            ).toISOString(),
            latestMessageRole: 'assistant',
          }))
    );
    return cache;
  });
  return (
    <QueryClientProvider client={client}>
      <AppFlagProvider initialFlags={APP_FLAG_DEFAULTS}>
        <DashboardDataProvider value={data}>
          <TooltipProvider>
            <SidebarProvider defaultOpen>
              <JovieAuthValuesProvider>
                <HeaderActionsProvider>
                  <ShellSidebarOverrideProvider>
                    <div className='h-screen w-full'>
                      <ChatFrame saved={saved} />
                    </div>
                  </ShellSidebarOverrideProvider>
                </HeaderActionsProvider>
              </JovieAuthValuesProvider>
            </SidebarProvider>
          </TooltipProvider>
        </DashboardDataProvider>
      </AppFlagProvider>
    </QueryClientProvider>
  );
}
const meta = {
  title: 'Chat/Sidebar index',
  component: Fixture,
  decorators: [withSignedInSession],
  parameters: {
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: '/app/chat' } },
  },
  args: { saved: false, empty: false },
} satisfies Meta<typeof Fixture>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NewChat: Story = {};
export const Saved: Story = {
  args: { saved: true },
  parameters: { nextjs: { navigation: { pathname: '/app/chat/0' } } },
};
export const Empty: Story = { args: { empty: true } };
