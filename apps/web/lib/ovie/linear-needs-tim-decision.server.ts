import 'server-only';

import type { ApprovalSourceDecider } from '@/lib/approvals/decide.server';
import { linearGraphql } from './linear-coordination-live';
import {
  type NeedsTimIssueState,
  planNeedsTimDecision,
} from './linear-needs-tim';

type LinearGraphql = typeof linearGraphql;

interface IssueQuery {
  readonly issue: {
    readonly identifier: string;
    readonly title: string;
    readonly state: { readonly type: string | null } | null;
    readonly labels: {
      readonly nodes: ReadonlyArray<{
        readonly id: string;
        readonly name: string;
      }>;
    };
    readonly comments: {
      readonly nodes: ReadonlyArray<{
        readonly body: string;
        readonly user: { readonly isMe: boolean } | null;
      }>;
    };
  } | null;
}

const ISSUE_QUERY = `query NeedsTimDecision($id: String!) {
  issue(id: $id) {
    identifier
    title
    state { type }
    labels { nodes { id name } }
    comments(first: 100) { nodes { body user { isMe } } }
  }
}`;

async function readIssue(
  graphql: LinearGraphql,
  id: string
): Promise<NeedsTimIssueState | null> {
  const { issue } = await graphql<IssueQuery>(ISSUE_QUERY, { id });
  if (!issue) return null;
  return {
    identifier: issue.identifier,
    title: issue.title,
    stateType: issue.state?.type ?? null,
    labels: issue.labels.nodes,
    // Only this integration's own comments can carry its decision marker.
    comments: issue.comments.nodes
      .filter(comment => comment.user?.isMe === true)
      .map(comment => comment.body),
  };
}

/**
 * Writes a founder's Inbox decision on a needs-Tim ask back to Linear: one
 * comment with the answer and note, then every needs-Tim label comes off.
 * Routine Linear writes (FLEET routine writes), so no new authority. The
 * decide path records the queue item and its audit line after this returns.
 */
export async function decideLinearNeedsTim(
  input: Parameters<ApprovalSourceDecider>[0],
  graphql: LinearGraphql = linearGraphql
): ReturnType<ApprovalSourceDecider> {
  const plan = planNeedsTimDecision(await readIssue(graphql, input.id), input);
  if (plan.kind !== 'write') {
    return plan.kind === 'duplicate'
      ? { outcome: 'recorded', duplicate: true }
      : { outcome: plan.kind };
  }
  if (plan.comment) {
    const { commentCreate } = await graphql<{
      commentCreate: { success: boolean };
    }>(
      'mutation NeedsTimDecisionComment($id: String!, $body: String!) { commentCreate(input: { issueId: $id, body: $body }) { success } }',
      { id: input.id, body: plan.comment }
    );
    if (!commentCreate.success) throw new Error('Linear commentCreate failed');
  }
  for (const labelId of plan.labelIds) {
    const { issueRemoveLabel } = await graphql<{
      issueRemoveLabel: { success: boolean };
    }>(
      'mutation NeedsTimDecisionLabel($id: String!, $labelId: String!) { issueRemoveLabel(id: $id, labelId: $labelId) { success } }',
      { id: input.id, labelId }
    );
    if (!issueRemoveLabel.success)
      throw new Error('Linear issueRemoveLabel failed');
  }
  return { outcome: 'recorded', duplicate: plan.comment === null };
}
