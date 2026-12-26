'use client';

import { ConfirmDialog } from '@jovie/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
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
