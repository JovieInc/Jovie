'use client';

import { Archive, Copy } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { type MouseEvent, useCallback, useState } from 'react';
import type {
  ContextMenuItemAction,
  ContextMenuState,
} from '@/components/shell/context-menu.types';
import type { SidebarThread } from '@/components/shell/SidebarThreadsSection';
import { APP_ROUTES } from '@/constants/routes';
import { useClipboard } from '@/hooks/useClipboard';
import { requestNewChat } from '@/lib/chat/new-chat-intent';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { useDeleteConversationMutation } from '@/lib/queries';

// The overlay only renders after a right-click, so its code stays out of
// every shell route's initial JS and loads on the first context menu.
const ContextMenuOverlay = dynamic(
  () =>
    import('@/components/shell/ContextMenuOverlay').then(
      m => m.ContextMenuOverlay
    ),
  { ssr: false }
);

const COPY_SESSION_LABEL = 'Copy session ID';
type ThreadContextMenuState = ContextMenuState;

export type UseChatThreadContextMenuOptions = {
  readonly activeThreadId?: string | null;
};

export function useChatThreadContextMenu(
  options: UseChatThreadContextMenuOptions = {}
) {
  const router = useRouter();
  const notifications = useNotifications();
  const deleteConversation = useDeleteConversationMutation();
  const { copy: copySessionId } = useClipboard({
    onSuccess: () => notifications.success('Session ID copied'),
    onError: () => notifications.error('Could not copy session ID'),
  });
  const [contextMenu, setContextMenu] = useState<ThreadContextMenuState | null>(
    null
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const archiveThread = useCallback(
    async (threadId: string) => {
      try {
        await deleteConversation.mutateAsync({ conversationId: threadId });
        notifications.success('Chat archived');
        if (options.activeThreadId === threadId) {
          requestNewChat();
          router.push(APP_ROUTES.CHAT);
        }
      } catch {
        notifications.error('Could not archive conversation');
      }
    },
    [deleteConversation, notifications, options.activeThreadId, router]
  );

  const buildMenuItems = useCallback(
    (thread: Pick<SidebarThread, 'id'>): ContextMenuItemAction[] => [
      {
        label: COPY_SESSION_LABEL,
        icon: Copy,
        onSelect: () => {
          void copySessionId(thread.id);
        },
      },
      {
        label: 'Archive',
        icon: Archive,
        tone: 'danger',
        onSelect: () => {
          void archiveThread(thread.id);
        },
      },
    ],
    [archiveThread, copySessionId]
  );

  const onThreadContextMenu = useCallback(
    (event: MouseEvent, thread: SidebarThread) => {
      event.preventDefault();
      event.stopPropagation();
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        items: buildMenuItems(thread),
      });
    },
    [buildMenuItems]
  );

  const contextMenuOverlay = contextMenu ? (
    <ContextMenuOverlay state={contextMenu} onClose={closeContextMenu} />
  ) : null;

  return {
    buildMenuItems,
    onThreadContextMenu,
    contextMenuOverlay,
  };
}
