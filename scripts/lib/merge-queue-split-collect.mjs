// Collection for the split merge-queue metrics (JOV-17606); the pure
// summary lives in merge-queue-split.mjs. Read-only GitHub reads, bounded:
// 1 ruleset read, sliced merge_group run pages (about 30 a day), <=60
// merged-head required-check batches, <=5 removal pages and 1 window count.
// Group heads carry up to 600 contexts and 400 check suites, so required
// checks are read only on merged PR heads, filtered by name.

const SHA = /^[a-f0-9]{40}$/;
const HEAD_BATCH = 2;
const MAX_REMOVAL_PAGES = 5;
const MAX_HEAD_BATCHES = 60;
const HEAD_SUITES = 40;
const SLICE_MS = 2 * 3_600_000;
const MIN_SLICE_MS = 15 * 60_000;

/**
 * Every merge_group workflow run in the window. The runs list caps a query at
 * 1,000 results, so slices start at two hours and halve while they overflow.
 */
export function listMergeGroupRuns(coreGh, repo, now, hours) {
  const runs = new Map();
  const slices = [];
  for (let end = now; end > now - hours * 3_600_000; end -= SLICE_MS)
    slices.push([Math.max(end - SLICE_MS, now - hours * 3_600_000), end]);
  let complete = true;
  while (slices.length) {
    const [start, end] = slices.shift();
    const range = `${new Date(start).toISOString()}..${new Date(end).toISOString()}`;
    const seen = new Set();
    let total;
    for (let page = 1; page <= 10; page++) {
      let body;
      try {
        body = coreGh([
          `repos/${repo}/actions/runs?event=merge_group&created=${range}&per_page=100&page=${page}`,
        ]);
      } catch {
        return null;
      }
      if (!Array.isArray(body?.workflow_runs)) return null;
      if (page === 1) {
        total = body.total_count;
        if (total >= 1000 && end - start > MIN_SLICE_MS) {
          const mid = Math.floor((start + end) / 2);
          slices.unshift([start, mid], [mid, end]);
          break;
        }
      }
      for (const run of body.workflow_runs) {
        seen.add(run.id);
        const previous = runs.get(run.id);
        if (!previous || (run.run_attempt ?? 1) >= (previous.run_attempt ?? 1))
          runs.set(run.id, run);
      }
      if (body.workflow_runs.length < 100) break;
    }
    if (total >= 1000 && end - start > MIN_SLICE_MS) continue;
    // New runs can arrive while paging the newest slice, so allow more, never fewer.
    if (!Number.isSafeInteger(total) || total >= 1000 || seen.size < total)
      complete = false;
  }
  return { runs: [...runs.values()], complete };
}

/** Required checks on merged PR heads, filtered by name (group heads are too wide to read). */
function fetchHeadChecks(gh, repo, heads, requiredContexts) {
  const [owner, name] = repo.split('/');
  const out = new Map();
  if (
    !requiredContexts?.length ||
    !/^[\w.-]+$/.test(owner ?? '') ||
    !/^[\w.-]+$/.test(name ?? '')
  )
    return out;
  const shas = [...new Set(heads.filter(s => SHA.test(s ?? '')))].slice(
    0,
    HEAD_BATCH * MAX_HEAD_BATCHES
  );
  const runs = requiredContexts
    .map(
      (context, i) =>
        `r${i}: checkRuns(first:1, filterBy:{checkType:LATEST, checkName:${JSON.stringify(context)}}) { nodes { conclusion completedAt } }`
    )
    .join(' ');
  for (let i = 0; i < shas.length; i += HEAD_BATCH) {
    const batch = shas.slice(i, i + HEAD_BATCH);
    const fields = batch
      .map(
        (sha, j) =>
          `g${j}: object(oid:"${sha}") { ... on Commit { checkSuites(first:${HEAD_SUITES}, filterBy:{appId:15368}) { totalCount nodes { ${runs} } } status { contexts { context state createdAt } } } }`
      )
      .join('\n');
    let repoData;
    try {
      const response = gh([
        'graphql',
        '-f',
        `query=query { repository(owner:"${owner}", name:"${name}") { ${fields} } }`,
      ]);
      repoData = response?.errors?.length ? null : response?.data?.repository;
    } catch {
      repoData = null;
    }
    if (!repoData) continue;
    batch.forEach((sha, j) => {
      const commit = repoData[`g${j}`];
      const suites = commit?.checkSuites;
      if (
        !Array.isArray(suites?.nodes) ||
        suites.totalCount > suites.nodes.length
      )
        return;
      const checks = {};
      requiredContexts.forEach((context, k) => {
        checks[context] = suites.nodes.flatMap(s => s[`r${k}`]?.nodes ?? []);
      });
      for (const c of commit.status?.contexts ?? [])
        (checks[c.context] ??= []).push({
          conclusion: c.state,
          completedAt: c.createdAt,
        });
      out.set(sha, checks);
    });
  }
  return out;
}

/** Ruleset-required contexts, all merge_group workflow runs, required checks on merged heads, queue removals and window counts. */
export function collectSplitInputs({
  gh,
  coreGh,
  repo,
  mergedPrs,
  now,
  hours,
  since,
}) {
  let requiredContexts = null;
  try {
    const rules = coreGh([`repos/${repo}/rules/branches/main`]);
    const contexts = rules
      .filter(r => r?.type === 'required_status_checks')
      .flatMap(r => r.parameters?.required_status_checks ?? [])
      .map(c => c?.context)
      .filter(c => typeof c === 'string' && c);
    requiredContexts = contexts.length ? [...new Set(contexts)].sort() : null;
  } catch {}

  const listed = listMergeGroupRuns(coreGh, repo, now, hours);
  const headChecks = fetchHeadChecks(
    gh,
    repo,
    mergedPrs.filter(pr => pr.baseRefName === 'main').map(pr => pr.headRefOid),
    requiredContexts
  );

  const removalQuery = `query($q:String!,$since:DateTime!,$after:String) {
    search(query:$q,type:ISSUE,first:100,after:$after) {
      pageInfo { hasNextPage endCursor }
      nodes { ... on PullRequest { number
        timelineItems(itemTypes:[REMOVED_FROM_MERGE_QUEUE_EVENT],since:$since,first:25) {
          filteredCount nodes { ... on RemovedFromMergeQueueEvent { createdAt reason } }
        } } }
    }
  }`;
  const removals = [];
  let removalsComplete = false;
  let after = null;
  for (let page = 0; page < MAX_REMOVAL_PAGES; page++) {
    const args = [
      'graphql',
      '-f',
      `query=${removalQuery}`,
      '-f',
      `q=repo:${repo} is:pr updated:>=${since}`,
      '-f',
      `since=${since}`,
    ];
    if (after) args.push('-f', `after=${after}`);
    let body;
    try {
      const response = gh(args);
      body = response?.errors?.length ? null : response?.data?.search;
    } catch {
      body = null;
    }
    if (
      !Array.isArray(body?.nodes) ||
      typeof body.pageInfo?.hasNextPage !== 'boolean' ||
      body.nodes.some(
        pr =>
          Number.isSafeInteger(pr?.number) &&
          !(pr.timelineItems?.filteredCount <= pr.timelineItems?.nodes?.length)
      )
    )
      break;
    for (const pr of body.nodes)
      for (const n of pr.timelineItems?.nodes ?? [])
        removals.push({
          pr: pr.number,
          createdAt: n.createdAt,
          reason: n.reason,
        });
    if (!body.pageInfo.hasNextPage) {
      removalsComplete = true;
      break;
    }
    after = body.pageInfo.endCursor;
  }

  let mergedCounts = null;
  const iso = hours => new Date(now - hours * 3_600_000).toISOString();
  const to = new Date(now).toISOString();
  const windows = { w6h: 6, w24h: 24, w7d: 168 };
  try {
    const fields = Object.entries(windows)
      .map(
        ([alias, hours]) =>
          `${alias}: search(query:"repo:${repo} is:pr is:merged base:main merged:${iso(hours)}..${to}",type:ISSUE,first:1) { issueCount }`
      )
      .join('\n');
    const data = gh(['graphql', '-f', `query=query { ${fields} }`])?.data;
    const counts = {
      '6h': data?.w6h?.issueCount,
      '24h': data?.w24h?.issueCount,
      '7d': data?.w7d?.issueCount,
    };
    if (Object.values(counts).every(Number.isSafeInteger))
      mergedCounts = counts;
  } catch {}

  return {
    requiredContexts,
    mergeGroupRuns: listed?.runs ?? null,
    mergeGroupRunsComplete: listed?.complete === true,
    headChecks,
    removals: removalsComplete ? removals : null,
    mergedCounts,
  };
}
