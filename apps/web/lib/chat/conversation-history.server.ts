import 'server-only';

import type { UIMessage } from 'ai';
import {
  SAVED_HISTORY_MAX_ROWS,
  savedRowsToHistory,
} from '@/lib/chat/conversation-history';
import { getCreatorConversationDetail } from '@/lib/chat/conversation-queries';
import { captureError } from '@/lib/error-tracking';

/**
 * Saved turns before `turnId`, oldest first. Reads twice before giving up:
 * a turn without its history answers as if the chat had just started. A lost
 * read is reported and the turn continues on what the browser sent.
 */
export async function loadEarlierTurns(input: {
  readonly conversationId: string;
  readonly turnId: string;
  readonly userId: string;
  readonly creatorProfileId: string;
}): Promise<UIMessage[]> {
  const read = async () => {
    const detail = await getCreatorConversationDetail({
      conversationId: input.conversationId,
      userId: input.userId,
      creatorProfileId: input.creatorProfileId,
      audience: 'customer',
      limit: SAVED_HISTORY_MAX_ROWS,
    });
    return savedRowsToHistory(detail?.messages ?? [], input.turnId);
  };

  try {
    return await read().catch(read);
  } catch (error) {
    await captureError('Chat turn answered without saved history', error, {
      feature: 'ai-chat',
      mode: 'history-load-failed',
      conversationId: input.conversationId,
      turnId: input.turnId,
    });
    return [];
  }
}
