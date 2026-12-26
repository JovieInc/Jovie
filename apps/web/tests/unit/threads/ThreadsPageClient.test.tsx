import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThreadsPageClient } from '@/app/app/(shell)/threads/ThreadsPageClient';
import { APP_ROUTES } from '@/constants/routes';

const {
  mockUseChatConversationsQuery,
  mutateAsync,
  copySessionId,
  mockNotificationsSuccess,
  mockNotificationsError,
} = vi.hoisted(() => ({
  mockUseChatConversationsQuery: vi.fn(),
  mutateAsync: vi.fn(),
  copySessionId: vi.fn(),
  mockNotificationsSuccess: vi.fn(),
  mockNotificationsError: vi.fn(),
}));

vi.mock('@/lib/queries/useChatConversationsQuery', () => ({
  useChatConversationsQuery: (...args: unknown[]) =>
    mockUseChatConversationsQuery(...args),
}));

vi.mock('@/lib/queries', () => ({
  useDeleteConversationMutation: () => ({
    mutateAsync,
    isPending: false,
  }),
}));

vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: (options?: { onSuccess?: () => void }) => ({
    copy: async (value: string) => {
      copySessionId(value);
      options?.onSuccess?.();
    },
    isSuccess: false,
  }),
}));

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({
    success: mockNotificationsSuccess,
    error: mockNotificationsError,
  }),
}));

describe('ChatsPageClient', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUseChatConversationsQuery.mockReset();
    mutateAsync.mockReset();
    copySessionId.mockReset();
    mockNotificationsSuccess.mockReset();
    mockNotificationsError.mockReset();
    mutateAsync.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('renders the chats shell and keeps the new chat CTA visible', () => {
    mockUseChatConversationsQuery.mockReturnValue({
      data: [
        {
          id: 'thread-older',
          title: 'Release rollout',
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-10T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
        {
          id: 'thread-newer',
          title: 'Pitch tasks',
          createdAt: '2026-05-02T00:00:00.000Z',
          updatedAt: '2026-05-12T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<ThreadsPageClient />);

    expect(mockUseChatConversationsQuery).toHaveBeenCalledWith({
      limit: 50,
    });
    expect(screen.queryByRole('heading', { name: 'Threads' })).toBeNull();
    expect(screen.getByRole('link', { name: 'New Chat' })).toHaveAttribute(
      'href',
      APP_ROUTES.CHAT
    );

    const threadLinks = screen
      .getAllByRole('link')
      .filter(link => link.getAttribute('href')?.startsWith('/app/chat/'));

    expect(threadLinks).toHaveLength(2);
    expect(threadLinks[0]).toHaveTextContent('Pitch tasks');
    expect(threadLinks[1]).toHaveTextContent('Release rollout');
  });

  it('filters chat rows locally and preserves unread styling', () => {
    localStorage.setItem(
      'jovie:sidebar-thread-read-at',
      JSON.stringify({
        'thread-unread': '2026-05-01T00:00:00.000Z',
      })
    );
    mockUseChatConversationsQuery.mockReturnValue({
      data: [
        {
          id: 'thread-unread',
          title: 'Unread answer',
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-12T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'streaming',
        },
        {
          id: 'thread-pitch',
          title: 'Pitch tasks',
          createdAt: '2026-05-02T00:00:00.000Z',
          updatedAt: '2026-05-10T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<ThreadsPageClient />);

    expect(
      screen.getByRole('link', { name: 'Unread answer, Running' })
    ).toHaveClass('text-primary-token');
    expect(document.querySelector('.anim-calm-breath')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Chats' }), {
      target: { value: 'Pitch' },
    });

    expect(
      screen.queryByRole('link', { name: 'Unread answer, Running' })
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Pitch tasks, Unread' })
    ).toBeInTheDocument();
  });

  it('renders the empty state when the local search does not match', () => {
    mockUseChatConversationsQuery.mockReturnValue({
      data: [
        {
          id: 'thread-1',
          title: 'Release rollout',
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-10T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<ThreadsPageClient />);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Chats' }), {
      target: { value: 'Missing' },
    });

    expect(screen.getByText('No Chats Match "Missing"')).toBeInTheDocument();
    expect(screen.getByTestId('chats-empty-state').tagName).toBe('OUTPUT');
    expect(screen.getByTestId('chats-empty-state')).not.toHaveClass(
      'border-dashed'
    );
    // The search miss offers the one useful step; the toolbar keeps New Chat.
    expect(screen.getAllByRole('link', { name: 'New Chat' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear Search' }));
    const search = screen.getByRole('searchbox', { name: 'Search Chats' });
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
  });

  it('opens per-chat actions from the hover menu and right-click', async () => {
    mockUseChatConversationsQuery.mockReturnValue({
      data: [
        {
          id: 'thread-newer',
          title: 'Pitch tasks',
          createdAt: '2026-05-02T00:00:00.000Z',
          updatedAt: '2026-05-12T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<ThreadsPageClient />);

    // Empty read-state baselines every row as read after mount.
    const threadLink = await screen.findByRole('link', {
      name: 'Pitch tasks',
    });
    fireEvent.contextMenu(threadLink);
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Copy Session ID' })
    );

    expect(copySessionId).toHaveBeenCalledWith('thread-newer');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Chat Actions for Pitch tasks',
      })
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }));
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({
        conversationId: 'thread-newer',
      });
    });
  });

  it('deletes all chats after confirmation', async () => {
    mockUseChatConversationsQuery.mockReturnValue({
      data: [
        {
          id: 'thread-older',
          title: 'Release rollout',
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-10T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
        {
          id: 'thread-newer',
          title: 'Pitch tasks',
          createdAt: '2026-05-02T00:00:00.000Z',
          updatedAt: '2026-05-12T00:00:00.000Z',
          latestMessageRole: 'assistant',
          latestTurnStatus: 'completed',
        },
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    render(<ThreadsPageClient />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete All Chats…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete All Chats…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete All' }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledTimes(2);
      expect(mutateAsync).toHaveBeenCalledWith({
        conversationId: 'thread-older',
      });
      expect(mutateAsync).toHaveBeenCalledWith({
        conversationId: 'thread-newer',
      });
      expect(mockNotificationsSuccess).toHaveBeenCalledWith(
        'All chats deleted'
      );
    });
  });
});
