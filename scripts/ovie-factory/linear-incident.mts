// api-budget: linear-requests 12/hr - one lookup plus one write per breaker or watchdog incident, at most four incidents an hour
import { createHash } from 'node:crypto';
import type { LinearClient } from '../../packages/api-client/linear.ts';

export type Incident = { identifier: string; created: boolean };

/**
 * A stable UUID (v4 format) for an idempotency key. Linear's IssueCreateInput
 * takes a client-chosen `id` and refuses a second issue with the same one, so
 * two writers racing search-then-create still file one issue.
 */
export function issueIdFromKey(key: string): string {
  const hex = createHash('sha256').update(key).digest('hex').slice(0, 32);
  const variant = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function issueById(
  client: LinearClient,
  id: string
): Promise<string | null> {
  const { issue } = await client.graphql<{
    issue: { identifier: string } | null;
  }>(`query ById($id:String!){issue(id:$id){identifier}}`, { id });
  return issue?.identifier ?? null;
}

export async function fileOrComment(
  client: LinearClient,
  input: {
    title: string;
    body: string;
    priority?: number;
    relatedTo?: string;
    assigneeId?: string;
    /** Same key, same issue: a concurrent or retried caller never files twice. */
    idempotencyKey?: string;
  }
): Promise<Incident> {
  const issueId = input.idempotencyKey
    ? issueIdFromKey(input.idempotencyKey)
    : undefined;
  const { issues, teams } = await client.graphql<{
    issues: { nodes: { id: string; identifier: string }[] };
    teams: { nodes: { id: string }[] };
  }>(
    `query Find($title:String!){
    issues(first:1,filter:{team:{key:{eq:"JOV"}},title:{eq:$title},state:{type:{nin:["completed","canceled"]}}}){nodes{id identifier}}
    teams(filter:{key:{eq:"JOV"}}){nodes{id}}
  }`,
    { title: input.title }
  );
  const existing = issues.nodes[0];
  if (existing) {
    const { comment } = await client.graphql<{ comment: { success: boolean } }>(
      `mutation Comment($input:CommentCreateInput!){comment:commentCreate(input:$input){success}}`,
      { input: { issueId: existing.id, body: input.body } },
      { maxAttempts: 1 }
    );
    if (!comment.success) throw new Error('Linear comment rejected');
    return { identifier: existing.identifier, created: false };
  }
  const team = teams.nodes[0];
  if (!team) throw new Error('Missing JOV team');
  let created: {
    success: boolean;
    issue: { id: string; identifier: string } | null;
  };
  try {
    ({ created } = await client.graphql<{ created: typeof created }>(
      `mutation Create($input:IssueCreateInput!){created:issueCreate(input:$input){success issue{id identifier}}}`,
      {
        input: {
          ...(issueId ? { id: issueId } : {}),
          teamId: team.id,
          title: input.title,
          description: input.body,
          priority: input.priority ?? 2,
          ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
        },
      },
      { maxAttempts: 1 }
    ));
  } catch (error) {
    // Another writer already created this incident under the same id.
    const winner = issueId ? await issueById(client, issueId) : null;
    if (winner) return { identifier: winner, created: false };
    throw error;
  }
  if (!created.success || !created.issue) {
    const winner = issueId ? await issueById(client, issueId) : null;
    if (winner) return { identifier: winner, created: false };
    throw new Error('Linear issue write rejected');
  }
  if (input.relatedTo)
    await client.graphql(
      `mutation Relate($input:IssueRelationCreateInput!){issueRelationCreate(input:$input){success}}`,
      {
        input: {
          issueId: created.issue.id,
          relatedIssueId: input.relatedTo,
          type: 'related',
        },
      },
      { maxAttempts: 1 }
    );
  return { identifier: created.issue.identifier, created: true };
}
