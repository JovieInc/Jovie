// api-budget: github-actions-token 12/hr - one successful-run query per primary or backup heartbeat
// api-budget: linear-requests 56/hr - twelve stale checks and eight failures reported inline and by completion events
import { createGitHubClient } from '../../packages/api-client/github.ts';
import type { LinearClient } from '../../packages/api-client/linear.ts';
import { linear } from './dispatch.mts';

type Run = { display_title: string; updated_at: string };
type CompletedRun = Run & { id: number; conclusion: string };

export function missedFailure(runs: CompletedRun[], now: number) {
  return runs.find(
    run =>
      run.conclusion !== 'success' && now - Date.parse(run.updated_at) < 3600000
  );
}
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
    issues: {
      nodes: {
        id: string;
        description: string | null;
        state: { type: string };
      }[];
    };
    teams: {
      nodes: {
        id: string;
        states: { nodes: { id: string; type: string }[] };
      }[];
    };
  }>(
    `query Incident($id:ID!){
    issues(filter:{id:{eq:$id}},includeArchived:true){nodes{id description state{type}}}
    teams(filter:{key:{eq:"JOV"}}){nodes{id states{nodes{id type}}}}
  }`,
    { id }
  );
  const existing = issues.nodes[0];
  const receipt = description.match(
    /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+/
  )?.[0];
  if (receipt && existing?.description?.includes(receipt)) return;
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
  if (!repo || !run) throw new Error('Missing Actions context');
  const link = `https://github.com/${repo}/actions/runs/${failed || run}`;
  let reason = `Dispatch run failed or was cancelled: ${link}`;
  if (!failed) {
    if (!token) throw new Error('Missing heartbeat token');
    try {
      const response = await createGitHubClient({ token }).rest(
        'GET',
        `/repos/${repo}/actions/workflows/ovie-dispatch.yml/runs?branch=main&status=completed&per_page=50`,
        undefined,
        { priority: 'poll' }
      );
      const runs = response.json<{ workflow_runs: CompletedRun[] }>()
        .workflow_runs;
      const failure = missedFailure(runs, Date.now());
      if (
        stale(
          runs.filter(r => r.conclusion === 'success'),
          Date.now()
        )
      ) {
        reason = `No successful live dispatch in the past hour. Watch: ${link}`;
      } else if (failure) {
        reason = `Dispatch run failed or was cancelled: https://github.com/${repo}/actions/runs/${failure.id}`;
      } else return;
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
