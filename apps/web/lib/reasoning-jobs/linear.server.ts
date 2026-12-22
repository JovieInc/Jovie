import 'server-only';

// api-budget: linear-requests 10/hr - reasoning-job workflow steps, about eight calls per job at six jobs per day

import { createHash } from 'node:crypto';
import { createWebLinearClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';

export interface ReasoningIssue {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly description: string | null;
  readonly stateType: string | null;
  readonly teamId: string | null;
  readonly labels: readonly string[];
}

function reasoningLinearClient() {
  const apiKey = env.LINEAR_API_KEY;
  if (!apiKey) throw new Error('LINEAR_API_KEY is not configured');
  return createWebLinearClient({
    identity: apiKey,
    authorization: () => apiKey,
  });
}

function linearRequest<T>(
  query: string,
  variables: Record<string, unknown>
): Promise<T> {
  return reasoningLinearClient().graphql<T>(query, variables, {
    priority: 'default',
  });
}

export function deterministicCommentId(idempotencyKey: string): string {
  const hex = createHash('sha256').update(idempotencyKey).digest('hex');
  const variant = ((Number.parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, '0');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `${variant}${hex.slice(18, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

export async function readReasoningIssue(
  issueId: string
): Promise<ReasoningIssue | null> {
  const data = await linearRequest<{
    issue: {
      id: string;
      identifier: string;
      title: string;
      description: string | null;
      state: { type: string } | null;
      team: { id: string } | null;
      labels: { nodes: Array<{ name: string }> };
    } | null;
  }>(
    'query ReasoningIssue($id: String!) { issue(id: $id) { id identifier title description state { type } team { id } labels { nodes { name } } } }',
    { id: issueId }
  );
  const issue = data.issue;
  if (!issue) return null;
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    description: issue.description,
    stateType: issue.state?.type ?? null,
    teamId: issue.team?.id ?? null,
    labels: issue.labels.nodes.map(label => label.name),
  };
}

export async function commentOnce(
  issueId: string,
  body: string,
  idempotencyKey: string
): Promise<string> {
  const id = deterministicCommentId(idempotencyKey);
  const existing = await linearRequest<{ comment: { id: string } | null }>(
    'query ReasoningComment($id: String!) { comment(id: $id) { id } }',
    { id }
  ).catch(() => ({ comment: null }));
  if (existing.comment) return id;
  await linearRequest<{ commentCreate: { success: boolean } }>(
    'mutation ReasoningComment($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
    { input: { id, issueId, body } }
  );
  return id;
}

export async function moveIssueToState(
  issueId: string,
  teamId: string,
  stateName: string
): Promise<void> {
  const states = await linearRequest<{
    workflowStates: { nodes: Array<{ id: string }> };
  }>(
    'query ReasoningState($team: ID!, $name: String!) { workflowStates(first: 1, filter: { team: { id: { eq: $team } }, name: { eq: $name } }) { nodes { id } } }',
    { team: teamId, name: stateName }
  );
  const stateId = states.workflowStates.nodes[0]?.id;
  if (!stateId) throw new Error(`Linear state ${stateName} not found`);
  await linearRequest<{ issueUpdate: { success: boolean } }>(
    'mutation ReasoningMove($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }',
    { id: issueId, stateId }
  );
}
