'use client';

import { ConfirmDialog } from '@jovie/ui';
import { Copy, Trash2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { type MouseEvent, useCallback, useState } from 'react';
import type {
  ContextMenuItem,
  ContextMenuState,
} from '@/components/shell/context-menu.types';
import type { SidebarThread } from '@/components/shell/SidebarThreadsSection';
import { APP_ROUTES } from '@/constants/routes';
import { useClipboard } from '@/hooks/useClipboard';
import { requestNewChat } from '@/lib/chat/new-chat-intent';
import { useNotifications } from '@/lib/hooks/useNotifications';

import { useDeleteConversationMutation } from '@/lib/queries';

export function useChatDeletion(activeId?: string | null) {
  const router = useRouter();
  const notifications = useNotifications();
  const deletion = useDeleteConversationMutation();
  const [target, requestDelete] = useState<string | null>(null);

  const deleteDialog = target && (
    <ConfirmDialog
      open
      onOpenChange={open => {
        if (!open) requestDelete(null);
      }}
      title='Delete this chat?'
      body='Its messages are gone for good.'
      confirmLabel='Delete'
      variant='destructive'
      onConfirm={async () => {
        await deletion.mutateAsync({ conversationId: target });
        notifications.success('Chat deleted');
        if (target === activeId) {
          requestNewChat();
          router.push(APP_ROUTES.CHAT);
        }
      }}
      onError={() => notifications.error('Could not delete chat')}
    />
  );
  return { requestDelete, deleteDialog };
}

// The overlay only renders after a right-click, so its code stays out of
// every shell route's initial JS and loads on the first context menu.
const ContextMenuOverlay = dynamic(
  () =>
    import('@/components/shell/ContextMenuOverlay').then(
      m => m.ContextMenuOverlay
    ),
  { ssr: false }
);

type ThreadContextMenuState = ContextMenuState;

export type UseChatThreadContextMenuOptions = {
  readonly activeThreadId?: string | null;
};

export function useChatThreadContextMenu(
  options: UseChatThreadContextMenuOptions = {}
) {
  const { requestDelete, deleteDialog } = useChatDeletion(
    options.activeThreadId
  );
  const notifications = useNotifications();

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

  const buildMenuItems = useCallback(
    (thread: SidebarThread): ContextMenuItem[] => [
      {
        label: 'Copy Session ID',
        icon: Copy,
        onSelect: () => {
          void copySessionId(thread.id);
        },
      },
      {
        label: 'Delete…',
        icon: Trash2,
        tone: 'danger',
        onSelect: () => {
          requestDelete(thread.id);
        },
      },
    ],
    [requestDelete, copySessionId]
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

  const contextMenuOverlay = (
    <>
      {contextMenu ? (
        <ContextMenuOverlay state={contextMenu} onClose={closeContextMenu} />
      ) : null}
      {deleteDialog}
    </>
  );

  return {
    onThreadContextMenu,
    contextMenuOverlay,
  };
}
