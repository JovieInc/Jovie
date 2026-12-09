import 'server-only';

import {
  SUMMER_UNAVAILABLE_ISSUE,
  summerCardApproval,
} from '@/lib/ovie/summer-approval-producer';
import { pendingSummerInboxCards } from '@/lib/ovie/summer-cards';
import { listSummerCards } from '@/lib/ovie/summer-cards.server';
import { profileApprovalProducer } from './profile-approval-producer.server';
import { type ApprovalProducer, createApprovalQueue } from './queue';
import { dbApprovalQueueStore } from './queue-store.server';

/**
 * Summer cards waiting on the founder: the queue's first producer. Later
 * sources (`design`, `would-you-buy`, `taste`, creator approvals) are new
 * producers in this list; the queue core does not change for them.
 */
export const summerApprovalProducer: ApprovalProducer = {
  source: 'summer',
  workspace: 'ov',
  unavailableIssue: SUMMER_UNAVAILABLE_ISSUE,
  async produce({ now }) {
    const cards = await listSummerCards({ status: 'pending' });
    return pendingSummerInboxCards(cards, now).map(summerCardApproval);
  },
};

export const approvalQueue = createApprovalQueue({
  store: dbApprovalQueueStore,
  producers: [summerApprovalProducer, profileApprovalProducer],
});
