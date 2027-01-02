// api-budget: github-app-core 96/hr - Gem doctor cache, at most 24 calls per 15 minutes across four shipping repos
import { readFileSync } from 'node:fs';
import { runGh } from '../../packages/api-client/gh.ts';

const SUPPLY_DEPTH_QUERY = `query($owner:String!,$name:String!){
repository(owner:$owner,name:$name){
mergeQueue(branch:"main"){entries{totalCount}}
}}`;
const BUDGET = { maxAttempts: 1, maxWaitMs: 0 };

const OPEN_PRS_QUERY = `query($owner:String!,$name:String!,$after:String){
repository(owner:$owner,name:$name){
pullRequests(states:OPEN,first:50,after:$after,baseRefName:"main",orderBy:{field:UPDATED_AT,direction:DESC}){
pageInfo{hasNextPage endCursor}
nodes{
number isDraft body updatedAt headRefOid headRefName mergeStateStatus isInMergeQueue isCrossRepository baseRefName
labels(first:30){nodes{name} pageInfo{hasNextPage}}
commits(last:1){nodes{commit{oid statusCheckRollup{contexts(first:100){
pageInfo{hasNextPage}
nodes{__typename ... on CheckRun{status conclusion} ... on StatusContext{state}}
}}}}}
author{login}
reviews(last:20,states:[APPROVED,COMMENTED,CHANGES_REQUESTED]){
nodes{author{login} body state submittedAt commit{oid}}
}
comments(last:30){nodes{author{login} body createdAt}}
}}}}`;

function parseGhJson(result) {
  if (result.code !== 0) {
    throw new Error(
      (result.stderr || result.stdout || `exit ${result.code}`).trim()
    );
  }
  const body = JSON.parse(result.stdout);
  if (body.errors?.length) throw new Error('GraphQL snapshot is incomplete');
  return body;
}

export function loadSnapshotFromFixture(snapshot) {
  return typeof snapshot === 'string'
    ? JSON.parse(readFileSync(snapshot, 'utf8'))
    : snapshot;
}

export async function fetchRepoSnapshot(repo, { runGh: run = runGh } = {}) {
  const [owner, name] = repo.split('/');
  const depthResult = await run(
    [
      'api',
      'graphql',
      '-f',
      `query=${SUPPLY_DEPTH_QUERY}`,
      '-F',
      `owner=${owner}`,
      '-F',
      `name=${name}`,
    ],
    { ...BUDGET, priority: 'report' }
  );
  const depthBody = parseGhJson(depthResult);
  const queueDepth =
    depthBody?.data?.repository?.mergeQueue?.entries?.totalCount ?? null;
  if (queueDepth !== 0) return { repo, queueDepth };

  let queueFreeze = null;
  try {
    const freezeResult = await run(
      ['api', `repos/${repo}/actions/variables/QUEUE_FREEZE`],
      { ...BUDGET, priority: 'poll' }
    );
    if (freezeResult.code === 0) {
      queueFreeze = JSON.parse(freezeResult.stdout)?.value ?? null;
    }
  } catch {
    queueFreeze = null;
  }

  const nodes = [];
  let after = null;
  for (let page = 0; page < 2; page += 1) {
    const args = [
      'api',
      'graphql',
      '-f',
      `query=${OPEN_PRS_QUERY}`,
      '-F',
      `owner=${owner}`,
      '-F',
      `name=${name}`,
    ];
    if (after) args.push('-F', `after=${after}`);
    const pageResult = await run(args, { ...BUDGET, priority: 'report' });
    const pageBody = parseGhJson(pageResult);
    const connection = pageBody.data.repository.pullRequests;
    for (const node of connection.nodes) {
      const commit = node.commits?.nodes?.[0]?.commit;
      const contexts = commit?.statusCheckRollup?.contexts;
      nodes.push({
        ...node,
        statusCheckRollup:
          commit?.oid === node.headRefOid && !contexts?.pageInfo?.hasNextPage
            ? (contexts?.nodes ?? [])
            : [],
        labelNames: (node.labels?.nodes ?? []).map(l => l.name),
        reviews: (node.reviews?.nodes ?? []).map(r => ({
          author: r.author,
          body: r.body,
          state: r.state,
          submittedAt: r.submittedAt,
          commit: r.commit,
        })),
        comments: (node.comments?.nodes ?? []).map(c => ({
          author: c.author,
          body: c.body,
          createdAt: c.createdAt,
        })),
      });
    }
    after = connection.pageInfo.hasNextPage
      ? connection.pageInfo.endCursor
      : null;
    if (!after) break;
  }

  const runnerHealth = { queuedRuns: null, recentCiFailureRate: null };
  try {
    const queued = await run(
      [
        'api',
        `repos/${repo}/actions/runs?status=queued&per_page=1&created=%3E%3D${new Date(Date.now() - 7200000).toISOString()}`,
      ],
      { ...BUDGET, priority: 'poll' }
    );
    if (queued.code === 0) {
      const body = JSON.parse(queued.stdout);
      runnerHealth.queuedRuns =
        typeof body.total_count === 'number' ? body.total_count : null;
    }
    const ciRuns = await run(
      [
        'api',
        `repos/${repo}/actions/workflows/ci.yml/runs?per_page=20&event=merge_group&created=%3E%3D${new Date(Date.now() - 21600000).toISOString()}`,
      ],
      { ...BUDGET, priority: 'poll' }
    );
    if (ciRuns.code === 0) {
      const body = JSON.parse(ciRuns.stdout);
      const runs = (body.workflow_runs ?? []).filter(
        row =>
          row.status === 'completed' &&
          ['success', 'failure', 'timed_out', 'startup_failure'].includes(
            row.conclusion
          )
      );
      if (runs.length >= 3) {
        const passed = runs.filter(row => row.conclusion === 'success').length;
        runnerHealth.recentCiFailureRate = (runs.length - passed) / runs.length;
      }
    }
  } catch {
    /* advisory */
  }

  return {
    repo,
    queueDepth,
    queueFreeze,
    openPrs: nodes,
    inventoryTruncated: after !== null,
    runnerHealth,
  };
}
