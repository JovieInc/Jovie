'use client';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { toast } from '@/components/feedback';
import { useFounderDoor } from '@/contexts/FounderDoorContext';
import { openChatWithDraft } from '@/lib/chat/open-chat-with-prompt';
import { getCacheScope } from '@/lib/queries/cache-isolation';
import { openWorkTask, type WorkTaskDraft } from '@/lib/tasks/work-draft';

export function useWorkDrafts() {
  const router = useRouter();
  const { chatMode } = useFounderDoor();
  return useMemo(
    () => ({
      onAskJovie(draft: string, profileId: string) {
        if (chatMode === 'ov') {
          toast.error('Switch to Jovie, then ask about this item again.');
          return;
        }
        if (
          getCacheScope().profileId !== profileId ||
          !openChatWithDraft(draft, router)
        )
          toast.error('Chat is unavailable. Reopen this item and try again.');
      },
      onTask(draft: WorkTaskDraft, profileId: string) {
        if (!openWorkTask(draft, profileId, router))
          toast.error('Tasks are unavailable. Reopen this item and try again.');
      },
    }),
    [chatMode, router]
  );
}
