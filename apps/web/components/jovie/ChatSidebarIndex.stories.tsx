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
import { ChatSidebarIndex } from './ChatSidebarIndex';
import { CHAT_EMPTY_HINT } from './chat-composer-copy';
import { ChatEmptyStateComposerRegion } from './components/ChatEmptyStateComposerRegion';
import { ChatEmptyStateGreeting } from './components/ChatEmptyStateGreeting';
import { ChatInput } from './components/ChatInput';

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
function ChatFrame({
  saved,
  empty,
}: {
  readonly saved: boolean;
  readonly empty: boolean;
}) {
  const [value, setValue] = useState('');
  const composer = (
    <ChatInput
      variant={saved ? 'compact' : 'hero'}
      isLoading={false}
      isSubmitting={false}
      onSubmit={event => event?.preventDefault()}
      value={value}
      onChange={setValue}
      placeholder={empty ? CHAT_EMPTY_HINT : undefined}
    />
  );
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
        saved ? (
          <div className='mx-auto flex h-full max-w-xl flex-col gap-6 px-6 py-6 text-sm text-primary-token'>
            <p className='self-end rounded-2xl bg-surface-2 px-4 py-2'>
              What should I do before Friday’s release?
            </p>
            <p>
              Start with the release link. Check that it opens on your phone,
              then add it to your profile and send it to your mailing list.
            </p>

            <div className='mt-auto'>{composer}</div>
          </div>
        ) : (
          <div className='h-full px-(--app-shell-header-padding-x) pb-3 max-lg:pb-2 lg:pb-5'>
            <ChatEmptyStateComposerRegion
              stableDocked={!empty}
              hideWelcomeHeader
              alignAbove='composer'
              above={
                !empty && !value ? (
                  <ChatEmptyStateGreeting firstName='Mira' />
                ) : undefined
              }
              firstChat={
                empty && !value
                  ? { firstName: 'Mira', onSelect: setValue }
                  : undefined
              }
            >
              {composer}
            </ChatEmptyStateComposerRegion>
          </div>
        )
      }
    />
  );
}
function Fixture({
  saved,
  empty,
  mode,
}: {
  readonly saved: boolean;
  readonly empty: boolean;
  readonly mode?: 'loading' | 'offline' | 'error' | 'denied' | 'long' | 'rtl';
}) {
  const [client] = useState(() => {
    const cache = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    if (
      mode === 'loading' ||
      mode === 'offline' ||
      mode === 'error' ||
      mode === 'denied'
    ) {
      const failed = mode === 'error' || mode === 'denied';
      cache.setQueryDefaults(queryKeys.chat.conversations(), {
        retryOnMount: false,
      });
      cache
        .getQueryCache()
        .build(cache, { queryKey: queryKeys.chat.conversations() })
        .setState({
          status: failed ? 'error' : 'pending',
          fetchStatus: failed
            ? 'idle'
            : mode === 'offline'
              ? 'paused'
              : 'fetching',
          error: failed
            ? new Error(mode === 'denied' ? 'Forbidden' : 'Unavailable')
            : null,
          errorUpdatedAt: Date.now(),
        });
      return cache;
    }
    const fixtureTitles =
      mode === 'long'
        ? [
            'Setlist, rehearsal schedule and travel budget for the autumn tour',
            ...titles,
          ]
        : mode === 'rtl'
          ? ['خطة جولة المهرجانات الصيفية في أوروبا وميزانية الرحلة', ...titles]
          : titles;
    cache.setQueryData(
      queryKeys.chat.conversations(),
      empty
        ? []
        : fixtureTitles.map((title, i) => ({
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
                    <div
                      dir={mode === 'rtl' ? 'rtl' : undefined}
                      className='h-screen w-full'
                    >
                      <ChatSidebarIndex
                        emptyHistory={empty}
                        conversationId={saved ? '0' : null}
                      />
                      <ChatFrame saved={saved} empty={empty} />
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

const pending: Story['beforeEach'] = () => {
  const original = globalThis.fetch;
  globalThis.fetch = (input, options) =>
    String(input).includes('/api/chat/conversations')
      ? new Promise<Response>(() => undefined)
      : original(input, options);
  return () => {
    globalThis.fetch = original;
  };
};
export const Loading: Story = {
  args: { mode: 'loading' },
  beforeEach: pending,
};
export const ErrorLoading: Story = { args: { mode: 'error' } };
export const PermissionDenied: Story = { args: { mode: 'denied' } };
export const Offline: Story = {
  args: { mode: 'offline' },
  beforeEach: pending,
};
export const LongContent: Story = { args: { mode: 'long' } };
export const RtlOverflow: Story = { args: { mode: 'rtl' } };
