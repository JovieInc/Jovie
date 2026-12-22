import { createHash } from 'node:crypto';
import type { ProducedApproval } from '@/lib/approvals/queue-types';

/** The Linear label that routes a JOV issue to the founder. */
export const NEEDS_TIM_LABEL = 'needs-tim';
export const LINEAR_NEEDS_TIM_ITEM_TYPE = 'ov.linear.needs-tim';
/** Most open asks the producer reads; the founder queue is never this deep. */
export const NEEDS_TIM_LIMIT = 50;

export const LINEAR_UNAVAILABLE_ISSUE =
  'Linear asks could not be loaded. Retry to check this source.';

export interface NeedsTimIssue {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly url: string;
  readonly priorityLabel: string | null;
  readonly state: { readonly name: string | null };
  readonly createdAt: string | null;
}

/**
 * An open JOV issue labelled `needs-tim` as a founder queue ask. The ask is
 * the title, so a retitle supersedes the item and other edits keep it. The
 * answer lives on the issue: the item closes when the label comes off or the
 * issue closes.
 */
export function linearNeedsTimApproval(
  issue: NeedsTimIssue,
  now: Date
): ProducedApproval {
  return {
    sourceRef: issue.id,
    revision: createHash('sha256')
      .update(`${issue.identifier}\u0000${issue.title}`)
      .digest('hex')
      .slice(0, 32),
    itemType: LINEAR_NEEDS_TIM_ITEM_TYPE,
    title: issue.title,
    recommendation: `Answer on ${issue.identifier} in Linear.`,
    facts: [
      issue.identifier,
      ...(issue.state.name ? [issue.state.name] : []),
      ...(issue.priorityLabel ? [issue.priorityLabel] : []),
      issue.url,
    ],
    risk: 'low',
    screenshotUrl: null,
    decisionDefault: null,
    rank: 3,
    createdAt: issue.createdAt ?? now.toISOString(),
    payload: issue,
  };
}

interface LinearIssueEvent {
  readonly type?: string;
  readonly data?: unknown;
  /** Linear sends the previous value of every field the update changed. */
  readonly updatedFrom?: {
    readonly labelIds?: unknown;
    readonly [field: string]: unknown;
  } | null;
}

/**
 * A JOV `Issue` event that can open or close a needs-Tim ask: the issue
 * carries the label now (created, edited, closed or deleted with it), or its
 * labels just changed (the label may have come off).
 */
export function isNeedsTimIssueEvent(payload: LinearIssueEvent): boolean {
  if (payload.type !== 'Issue') return false;
  const data = payload.data as
    | {
        readonly team?: { readonly key?: string };
        readonly labels?: ReadonlyArray<{ readonly name?: string }>;
      }
    | undefined;
  const teamKey = data?.team?.key;
  if (teamKey && teamKey !== 'JOV') return false;
  const labelled =
    data?.labels?.some(label => label.name === NEEDS_TIM_LABEL) === true;
  return labelled || Array.isArray(payload.updatedFrom?.labelIds);
}
