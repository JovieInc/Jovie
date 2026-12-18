// api-budget: linear-requests 12/hr - one lookup plus one write per breaker or watchdog incident, at most four incidents an hour
import type { LinearClient } from '../../packages/api-client/linear.ts';

export type Incident = { identifier: string; created: boolean };

export async function fileOrComment(
  client: LinearClient,
  input: {
    title: string;
    body: string;
    priority?: number;
    relatedTo?: string;
    assigneeId?: string;
  }
): Promise<Incident> {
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
  const { created } = await client.graphql<{
    created: {
      success: boolean;
      issue: { id: string; identifier: string } | null;
    };
  }>(
    `mutation Create($input:IssueCreateInput!){created:issueCreate(input:$input){success issue{id identifier}}}`,
    {
      input: {
        teamId: team.id,
        title: input.title,
        description: input.body,
        priority: input.priority ?? 2,
        ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
      },
    },
    { maxAttempts: 1 }
  );
  if (!created.success || !created.issue)
    throw new Error('Linear issue write rejected');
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
