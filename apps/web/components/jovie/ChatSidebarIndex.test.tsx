import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { SidebarContextualIndex } from '@/components/shell/SidebarContextualIndex';
import {
  readThreadReadState,
  THREAD_READ_STORAGE_KEY,
} from '@/components/shell/sidebar-thread-status';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import {
  ShellSidebarOverrideProvider,
  useShellContextualIndex,
} from '@/contexts/ShellSidebarOverrideContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatSidebarIndex } from './ChatSidebarIndex';

const state = vi.hoisted(() => ({
  chats: ['Spring release', 'Tour', 'Press'].map((title, i) => ({
    id: String(i),
    title,
    latestMessageRole: 'assistant',
    updatedAt: new Date(
      Date.parse('2026-04-06T12:00:00Z') - i * 86400000
    ).toISOString(),
  })),
  path: '/app/chat',
  empty: false,
  error: false,
  loading: false,
  offline: false,
  retry: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => state.path,
  useRouter: () => ({}),
}));
vi.mock('@/components/shell/useChatThreadContextMenu', () => ({
  useChatThreadContextMenu: () => ({
    buildMenuItems: () => [{ label: 'Archive', onSelect: vi.fn() }],
  }),
}));
vi.mock('@/lib/queries/useChatConversationsQuery', () => ({
  useChatConversationsQuery: () => ({
    data:
      state.error || state.loading || state.offline
        ? undefined
        : state.empty
          ? []
          : state.chats,
    isError: state.error,
    isLoading: state.loading,
    isPaused: state.offline,
    refetch: state.retry,
  }),
}));
function Host() {
  const index = useShellContextualIndex();
  return index ? (
    <SidebarContextualIndex search={index.search} nav={null}>
      {index.content}
    </SidebarContextualIndex>
  ) : null;
}
function mount() {
  return render(
    <SidebarProvider defaultOpen>
      <ShellSidebarOverrideProvider>
        <ChatSidebarIndex emptyHistory={state.empty} conversationId={null} />
        <HeaderActionsProvider>
          <Host />
        </HeaderActionsProvider>
      </ShellSidebarOverrideProvider>
    </SidebarProvider>
  );
}
afterEach(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  vi.setSystemTime(new Date('2026-04-06T12:00:00Z'));
  state.empty = false;
  state.error = false;
  state.loading = false;
  state.offline = false;
  state.path = '/app/chat';
  localStorage.clear();
});
it.each(['/app/chat', '/app/chat/1'])(
  'filters the contextual list and reaches every chat by keyboard on %s',
  async path => {
    state.path = path;
    const user = userEvent.setup();
    mount();
    const filter = await screen.findByRole('searchbox', {
      name: 'Filter chats',
    });
    expect(screen.queryByTestId('chat-history-trigger')).toBeNull();
    expect(screen.getByText('Today')).toBeVisible();
    expect(screen.getByText('Earlier')).toBeVisible();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(3);
    expect(links[1].getAttribute('aria-current')).toBe(
      path.endsWith('/1') ? 'page' : null
    );
    filter.focus();
    for (const link of links) {
      await user.tab();
      expect(link).toHaveFocus();
      await user.tab();
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        expect.stringContaining('Chat options')
      );
    }
    await user.type(filter, 'release SPR');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    await user.keyboard('{Escape}{ArrowUp}');
    expect(links[2].getAttribute('href')).toBe('/app/chat/2');
    expect(screen.getByRole('link', { name: 'Press' })).toHaveFocus();
  }
);
it('renders no list or placeholder when history is empty', () => {
  state.empty = true;
  mount();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByText('No chats yet')).toBeNull();
  expect(screen.queryByTestId('chat-contextual-index')).toBeNull();
  expect(screen.queryByText('Today')).toBeNull();
});
it('offers a retry when history fails', async () => {
  state.error = true;
  mount();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.retry).toHaveBeenCalled();
});

it('marks only the selected conversation read', async () => {
  state.path = '/app/chat/1';
  localStorage.setItem(
    THREAD_READ_STORAGE_KEY,
    JSON.stringify({ '0': '2020-01-01', '1': '2020-01-01' })
  );
  mount();
  expect(
    await screen.findByRole('link', { name: 'Spring release, unread' })
  ).toBeVisible();
  expect(screen.getByRole('link', { name: 'Tour' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(readThreadReadState()['1']).toBe(state.chats[1].updatedAt);
  expect(readThreadReadState()['0']).toBe('2020-01-01');
});

it.each(['loaded', 'empty', 'loading', 'error', 'offline'] as const)(
  'has no axe violations when %s',
  async mode => {
    if (mode !== 'loaded') state[mode] = true;
    const { container } = mount();
    if (mode === 'loading')
      expect(screen.getByRole('status')).toHaveTextContent('Loading chats');
    if (mode === 'offline')
      expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expectNoA11yViolations(container);
  }
);

it('opens the first match with Enter and leaves a blank filter with Escape', async () => {
  const user = userEvent.setup();
  mount();
  const filter = screen.getByRole('searchbox');
  await user.type(filter, 'tour');
  const link = screen.getByRole('link', { name: 'Tour' });
  const activate = vi.spyOn(link, 'click').mockImplementation(() => undefined);
  await user.keyboard('{Enter}');
  expect(activate).toHaveBeenCalledOnce();
  await user.keyboard('{Escape}{Escape}');
  expect(filter).not.toHaveFocus();
  await user.type(filter, 'nonexistent');
  expect(screen.getByRole('status')).toHaveTextContent('No matching chats');
});
it('opens row actions by keyboard and restores focus on Escape', async () => {
  const user = userEvent.setup();
  mount();
  const trigger = screen.getByRole('button', { name: 'Chat options for Tour' });
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(
    await screen.findByRole('menuitem', { name: 'Archive' })
  ).toBeVisible();
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
});
