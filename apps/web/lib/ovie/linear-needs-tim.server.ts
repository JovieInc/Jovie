import 'server-only';

import { approvalQueue } from '@/lib/approvals/queue.server';
import { OVIE_FOUNDER_QUEUE } from '@/lib/approvals/queue-types';
import { captureError } from '@/lib/error-tracking';
import { isNeedsTimIssueEvent } from './linear-needs-tim';

/**
 * Open or close needs-Tim asks when Linear reports the change, not on the
 * next Inbox read. The read-time refill stays the backstop if this fails.
 */
export async function syncNeedsTimInbox(
  payload: Parameters<typeof isNeedsTimIssueEvent>[0]
): Promise<void> {
  if (!isNeedsTimIssueEvent(payload)) return;
  try {
    await approvalQueue.refill(OVIE_FOUNDER_QUEUE, { force: true });
  } catch (error) {
    await captureError('Linear needs-Tim inbox sync failed', error, {
      route: '/api/webhooks/linear',
    });
  }
}
