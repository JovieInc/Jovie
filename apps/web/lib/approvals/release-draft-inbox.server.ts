import 'server-only';

import { logger } from '@/lib/utils/logger';
import { approvalQueue } from './queue.server';
import {
  type ReleaseDraftInboxItem,
  releaseDraftPayloadSchema,
} from './release-draft-item';

/**
 * The signed-in artist's open release drafts for the web Jovie inbox.
 * Fail-soft: the inbox still renders when the queue is unavailable.
 */
export async function loadReleaseDraftInboxItems(
  userId: string
): Promise<readonly ReleaseDraftInboxItem[]> {
  const scope = { workspace: 'customer', recipientUserId: userId } as const;
  try {
    await approvalQueue.refill(scope, { force: true });
    const open = await approvalQueue.listOpen(scope);
    return open.flatMap(item => {
      if (item.source !== 'release-draft') return [];
      const payload = releaseDraftPayloadSchema.safeParse(item.payload);
      if (!payload.success) return [];
      return [
        {
          id: item.id,
          revision: item.revision,
          title: item.title,
          facts: item.facts,
          payload: payload.data,
        },
      ];
    });
  } catch (error) {
    logger.error('[opportunity-inbox] release drafts unavailable', error);
    return [];
  }
}
