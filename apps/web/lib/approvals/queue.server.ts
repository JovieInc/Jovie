import 'server-only';

import { FOUNDER_APPROVAL_PRODUCERS } from '@/lib/ovie/founder-approval-producers.server';
import { profileApprovalProducer } from './profile-approval-producer.server';
import { createApprovalQueue } from './queue';
import { dbApprovalQueueStore } from './queue-store.server';
import { releaseDraftProducer } from './release-draft-producer.server';

/**
 * The durable approval queue. Founder sources (Summer, Linear needs-Tim) come
 * from the Ovie producer list; creator sources are listed here. The queue
 * core does not change for a new producer.
 */
export const approvalQueue = createApprovalQueue({
  store: dbApprovalQueueStore,
  producers: [
    ...FOUNDER_APPROVAL_PRODUCERS,
    profileApprovalProducer,
    releaseDraftProducer,
  ],
});
