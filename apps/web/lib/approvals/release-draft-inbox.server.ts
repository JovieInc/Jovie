import 'server-only';

import { listDistributionDraftsForRun } from '@/lib/release-to-revenue/distribution-drafts';
import { logger } from '@/lib/utils/logger';
import { approvalQueue } from './queue.server';
import {
  isReleaseDraftActionable,
  type ReleaseDraftInboxItem,
  type ReleaseDraftPayload,
  releaseDraftPayloadSchema,
  releaseDraftSendState,
} from './release-draft-item';

/**
 * An item stays open while its answer is in flight. Read the draft itself so
 * a send under way shows as sending, never as something to approve again.
 */
async function readSends(
  userId: string,
  payloads: readonly ReleaseDraftPayload[]
): Promise<Map<string, ReleaseDraftInboxItem['send']>> {
  const sends = new Map<string, ReleaseDraftInboxItem['send']>();
  const runIds = [...new Set(payloads.map(payload => payload.runId))];
  await Promise.all(
    runIds.map(async runId => {
      const drafts = await listDistributionDraftsForRun({ runId, userId });
      for (const draft of drafts?.items ?? []) {
        const state = releaseDraftSendState(draft);
        if (state.kind !== 'unsent') sends.set(`${runId}:${draft.id}`, state);
      }
    })
  );
  return sends;
}

/**
 * The signed-in artist's open release drafts for the web Jovie inbox.
 * Fail-soft: the inbox still renders when the queue is unavailable.
 */
export async function loadReleaseDraftInboxItems(
  userId: string
): Promise<readonly ReleaseDraftInboxItem[]> {
  const scope = { workspace: 'customer', recipientUserId: userId } as const;
  try {
    const refill = await approvalQueue.refill(scope, { force: true });
    if (refill?.failedSources.includes('release-draft')) return [];
    const open = await approvalQueue.listOpen(scope);
    const items = open.flatMap(item => {
      if (item.source !== 'release-draft') return [];
      const payload = releaseDraftPayloadSchema.safeParse(item.payload);
      if (!payload.success || !isReleaseDraftActionable(payload.data))
        return [];
      return [{ item, payload: payload.data }];
    });
    const sends = await readSends(
      userId,
      items.map(({ payload }) => payload)
    );
    return items.map(({ item, payload }) => ({
      id: item.id,
      revision: item.revision,
      title: item.title,
      facts: item.facts,
      payload,
      send: sends.get(`${payload.runId}:${payload.draftId}`) ?? null,
    }));
  } catch (error) {
    logger.error('[opportunity-inbox] release drafts unavailable', error);
    return [];
  }
}
