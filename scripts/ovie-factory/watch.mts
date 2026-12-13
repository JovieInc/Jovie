// api-budget: github-actions-token 12/hr - one successful-run query per primary or backup heartbeat
// api-budget: linear-requests 40/hr - incident lookup and upsert on twelve stale checks and eight dispatch failures
import { createGitHubClient } from '../../packages/api-client/github.ts';
import type { LinearClient } from '../../packages/api-client/linear.ts';
import { linear } from './dispatch.mts';

type Run = { display_title: string; updated_at: string };
export function stale(runs: Run[], now: number) {
  return !runs.some(
    run =>
      run.display_title === 'Ovie dispatch live' &&
      now - Date.parse(run.updated_at) < 3600000
  );
}

export async function alert(client: LinearClient, description: string) {
  const id = '5624d98c-356b-43bf-8307-37b7639e542e';
  const { issues, teams } = await client.graphql<{
    issues: { nodes: { id: string; state: { type: string } }[] };
    teams: {
      nodes: {
        id: string;
        states: { nodes: { id: string; type: string }[] };
      }[];
    };
  }>(
    `query Incident($id:ID!){
    issues(filter:{id:{eq:$id}},includeArchived:true){nodes{id state{type}}}
    teams(filter:{key:{eq:"JOV"}}){nodes{id states{nodes{id type}}}}
  }`,
    { id }
  );
  const existing = issues.nodes[0];
  const team = teams.nodes[0];
  const stateId = team.states.nodes.find(s => s.type === 'unstarted')?.id;
  if (!stateId) throw new Error('Missing Jovie unstarted state');
  const result = existing
    ? await client.graphql<{ change: { success: boolean } }>(
        `mutation Refresh($id:String!,$input:IssueUpdateInput!){
      change:issueUpdate(id:$id,input:$input){success}}`,
        {
          id,
          input: {
            description,
            ...(['completed', 'canceled'].includes(existing.state.type)
              ? { stateId }
              : {}),
          },
        }
      )
    : await client.graphql<{ change: { success: boolean } }>(
        `mutation Open($input:IssueCreateInput!){
      change:issueCreate(input:$input){success}}`,
        {
          input: {
            id,
            teamId: team.id,
            stateId,
            title: 'Ovie dispatcher failed or missed its hourly heartbeat',
            description,
            priority: 2,
          },
        },
        { maxAttempts: 1 }
      );
  if (!result.change.success) throw new Error('Incident write rejected');
}

async function watch() {
  const {
    GH_TOKEN: token,
    GITHUB_REPOSITORY: repo,
    FAILED_RUN: failed,
    GITHUB_RUN_ID: run,
  } = process.env;
  if (!repo || !token || !run) throw new Error('Missing Actions context');
  const link = `https://github.com/${repo}/actions/runs/${failed || run}`;
  let reason = `Dispatch run failed or was cancelled: ${link}`;
  if (!failed) {
    try {
      const response = await createGitHubClient({ token }).rest(
        'GET',
        `/repos/${repo}/actions/workflows/ovie-dispatch.yml/runs?branch=main&status=success&per_page=50`,
        undefined,
        { priority: 'poll' }
      );
      const runs = response.json<{ workflow_runs: Run[] }>().workflow_runs;
      if (!stale(runs, Date.now())) return;
      reason = `No successful live dispatch in the past hour. Watch: ${link}`;
    } catch {
      await alert(linear(), `Unable to verify dispatcher heartbeat: ${link}`);
      throw new Error('Heartbeat read failed');
    }
  }
  await alert(
    linear(),
    `${reason}\n\nSee JOV-17290. Check the Actions summary and current Linear delegates before retrying.`
  );
}

if (import.meta.main)
  await watch().catch(() => {
    console.error(
      'Watchdog failed. Verify GitHub read and Linear incident access.'
    );
    process.exitCode = 1;
  });
