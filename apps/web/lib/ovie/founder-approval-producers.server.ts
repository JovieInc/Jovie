import 'server-only';

import type { ApprovalProducer } from '@/lib/approvals/queue-types';
import { growthIdeaProducer } from './growth/growth-linear.server';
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

/** Open JOV issues labelled `needs-tim`. */
export const linearNeedsTimProducer: ApprovalProducer = {
  source: 'linear',
  workspace: 'ov',
  unavailableIssue: LINEAR_UNAVAILABLE_ISSUE,
  async produce({ now }) {
    const issues = await createLiveFounderWorkReader().listLinearIssues(
      NEEDS_TIM_LIMIT,
      true,
      NEEDS_TIM_LABEL
    );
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
  growthIdeaProducer,
];
