import { createHash } from 'node:crypto';
import type { ApprovalDecision } from '@/lib/approvals/contract';
import type { ProducedApproval } from '@/lib/approvals/queue-types';
import { isNeedsTimBinaryLabel } from './needs-tim-labels.mjs';

export { NEEDS_TIM_BINARY_LABELS } from './needs-tim-labels.mjs';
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

/** The ask is the title, so a retitle is a new revision. */
export function needsTimRevision(issue: {
  readonly identifier: string;
  readonly title: string;
}): string {
  return createHash('sha256')
    .update(`${issue.identifier}\u0000${issue.title}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * An open JOV issue carrying a needs-Tim label as a founder queue ask. The ask is
 * the title, so a retitle supersedes the item and other edits keep it. The
 * answer lives on the issue: an Inbox decision writes it there (see
 * planNeedsTimDecision), and the item closes when the label comes off or the
 * issue closes.
 */
export function linearNeedsTimApproval(
  issue: NeedsTimIssue,
  now: Date
): ProducedApproval {
  return {
    sourceRef: issue.id,
    revision: needsTimRevision(issue),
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
 * carries a needs-Tim label now (created, edited, closed or deleted with it), or its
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
    data?.labels?.some(label => isNeedsTimBinaryLabel(label.name)) === true;
  return labelled || Array.isArray(payload.updatedFrom?.labelIds);
}

/** Only a marker that ends the comment counts, so a quoted one never does. */
const DECISION_MARKER =
  /<!-- jovie-approval:([a-f0-9]{32}):(approve|reject) -->\s*$/u;

export interface NeedsTimIssueState {
  readonly identifier: string;
  readonly title: string;
  readonly stateType: string | null;
  readonly labels: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
  }>;
  readonly comments: readonly string[];
}

export interface NeedsTimDecisionInput {
  readonly revision: string;
  readonly decision: ApprovalDecision;
  readonly note: string | null;
}

export type NeedsTimDecisionPlan =
  | { readonly kind: 'closed' | 'conflict' | 'duplicate' }
  | {
      readonly kind: 'write';
      readonly comment: string | null;
      readonly labelIds: readonly string[];
    };

/** The Linear comment that carries an Inbox decision onto the issue. */
export function needsTimDecisionComment(input: NeedsTimDecisionInput): string {
  const answer = input.decision === 'approve' ? 'Accepted' : 'Declined';
  const note = input.note
    ? `\n\n> ${input.note.replace(/</gu, '&lt;').replace(/\n/gu, '\n> ')}`
    : '';
  return `${answer} in the Jovie Inbox.${note}\n\n<!-- jovie-approval:${input.revision}:${input.decision} -->`;
}

/**
 * What an Inbox decision does on the issue. The marker comment makes a retry
 * idempotent: a written answer is not written twice, and the label removal
 * that follows it is finished. An issue answered in Linear (label already
 * off, or the issue closed) is `closed`, so the Inbox never overrides it; a
 * different answer already on this revision, or a retitled ask, is
 * `conflict`.
 */
export function planNeedsTimDecision(
  issue: NeedsTimIssueState | null,
  input: NeedsTimDecisionInput
): NeedsTimDecisionPlan {
  if (!issue) return { kind: 'closed' };
  if (needsTimRevision(issue) !== input.revision) return { kind: 'conflict' };
  const written = issue.comments
    .map(body => DECISION_MARKER.exec(body))
    .find(match => match?.[1] === input.revision)?.[2];
  if (written && written !== input.decision) return { kind: 'conflict' };
  const labelIds = issue.labels
    .filter(item => isNeedsTimBinaryLabel(item.name))
    .map(item => item.id);
  if (labelIds.length === 0) return { kind: written ? 'duplicate' : 'closed' };
  if (issue.stateType === 'completed' || issue.stateType === 'canceled') {
    return { kind: written ? 'duplicate' : 'closed' };
  }
  return {
    kind: 'write',
    comment: written ? null : needsTimDecisionComment(input),
    labelIds,
  };
}
