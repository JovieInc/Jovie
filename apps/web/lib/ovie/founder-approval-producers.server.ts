import 'server-only';

import type { ApprovalProducer } from '@/lib/approvals/queue-types';
import { captureError } from '@/lib/error-tracking';
import {
  LINEAR_UNAVAILABLE_ISSUE,
  linearNeedsTimApproval,
  NEEDS_TIM_LABEL,
  NEEDS_TIM_LIMIT,
} from './linear-needs-tim';
import { createLiveFounderWorkReader } from './mcp/founder-work';
import {
  SUMMER_UNAVAILABLE_ISSUE,
  summerCardApproval,
} from './summer-approval-producer';
import { pendingSummerInboxCards } from './summer-cards';
import { listSummerCards } from './summer-cards.server';

/** Summer cards waiting on the founder. */
export const summerApprovalProducer: ApprovalProducer = {
  source: 'summer',
  workspace: 'ov',
  unavailableIssue: SUMMER_UNAVAILABLE_ISSUE,
  async produce({ now }) {
    const cards = await listSummerCards({ status: 'pending' });
    return pendingSummerInboxCards(cards, now).map(summerCardApproval);
  },
};

/**
 * Open JOV issues labelled `needs-tim`. A read failure, including the label
 * missing from JOV, is reported and rethrown so the queue shows the source as
 * unavailable rather than as nothing waiting (JOV-17774).
 */
export const linearNeedsTimProducer: ApprovalProducer = {
  source: 'linear',
  workspace: 'ov',
  unavailableIssue: LINEAR_UNAVAILABLE_ISSUE,
  async produce({ now }) {
    const issues = await createLiveFounderWorkReader()
      .listLinearIssues(NEEDS_TIM_LIMIT, true, NEEDS_TIM_LABEL)
      .catch(async (error: unknown) => {
        await captureError('Ovie needs-tim Linear source unreadable', error, {
          route: 'ovie/founder-approval-producers',
          label: NEEDS_TIM_LABEL,
        });
        throw error;
      });
    return issues.flatMap(issue =>
      issue.id && issue.identifier && issue.title && issue.url
        ? [
            linearNeedsTimApproval(
              {
                id: issue.id,
                identifier: issue.identifier,
                title: issue.title,
                url: issue.url,
                priorityLabel: issue.priorityLabel,
                state: { name: issue.state.name },
                createdAt: issue.createdAt,
              },
              now
            ),
          ]
        : []
    );
  },
};

/**
 * The Ovie founder queue's producers, kept in the operator tree so the shared
 * queue imports one operator module. A new founder source is a row here.
 */
export const FOUNDER_APPROVAL_PRODUCERS: readonly ApprovalProducer[] = [
  summerApprovalProducer,
  linearNeedsTimProducer,
];
