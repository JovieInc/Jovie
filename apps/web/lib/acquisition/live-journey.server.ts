import 'server-only';
import { env } from '@/lib/env-server';
import { resolveHudGithubToken } from '@/lib/github/hud-token.server';
import { serverFetch } from '@/lib/http/server-fetch';
import { resolveCommitSha } from '@/lib/observability/build-info';
import { validateEvidence } from '../../../../scripts/lib/promotion-journey-evidence.mjs';
import { CONE_WORKFLOWS } from './eligibility';
import type { WorkflowRunRead, WorkflowRunReceipt } from './eligibility.server';

/** Skipped or missing named job counts as failure unless the run cancelled. */
export function jobConclusion(
  jobs: ReadonlyArray<Record<string, unknown>>,
  jobName: string,
  runConclusion: string | null
): string | null {
  const job = jobs.find(item => item.name === jobName);
  const conclusion =
    typeof job?.conclusion === 'string' ? job.conclusion : null;
  if (conclusion && conclusion !== 'skipped') return conclusion;
  return runConclusion === 'cancelled' ? 'cancelled' : 'failure';
}

type Row = Record<string, unknown>;
const missing = { status: 'observed', run: null } as const;

export async function readConeWorkflow(
  workflowSpec: string
): Promise<WorkflowRunRead> {
  const owner = env.HUD_GITHUB_OWNER;
  const repo = env.HUD_GITHUB_REPO;
  const token = await resolveHudGithubToken();
  if (!token || !owner || !repo) {
    return { status: 'unavailable', reason: 'GitHub read is not configured.' };
  }
  const repoUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [file, jobName] = workflowSpec.split('#', 2);
  const sha = jobName ? resolveCommitSha() : undefined;
  if (jobName && !sha) return missing;
  const request = (path: string) =>
    serverFetch(repoUrl + '/actions/' + path, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      cache: 'no-store',
      context: 'Acquisition eligibility workflow run',
      timeoutMs: 8000,
    });
  const m2 = workflowSpec === CONE_WORKFLOWS.revenuePath;
  const query =
    'branch=main&' +
    (sha ? '' : 'status=completed&') +
    'per_page=' +
    (jobName || m2 ? 10 : 1) +
    (sha ? '&head_sha=' + sha : '');
  const runs = await request(
    'workflows/' + encodeURIComponent(file) + '/runs?' + query
  );
  if (!runs.ok) return unavailable(runs);
  const { workflow_runs: list } = (await runs.json()) as {
    workflow_runs: Row[];
  };
  for (const row of list) {
    if (
      sha &&
      (row.head_sha !== sha ||
        !['push', 'workflow_dispatch'].includes(String(row.event)))
    )
      continue;
    if (typeof row.created_at !== 'string') return missing;
    const run = {
      createdAt: row.created_at,
      headSha: typeof row.head_sha === 'string' ? row.head_sha : null,
      url: typeof row.html_url === 'string' ? row.html_url : null,
      conclusion: typeof row.conclusion === 'string' ? row.conclusion : null,
    };
    if (sha && jobName) {
      if (
        !Number.isSafeInteger(row.id) ||
        typeof row.run_attempt !== 'number' ||
        !Number.isSafeInteger(row.run_attempt) ||
        row.run_attempt < 1
      )
        return missing;
      // A GitHub rerun temporarily removes the entire run from the completed
      // filter. Only the previous completed attempt can count in that window.
      const attempt =
        row.status === 'completed' ? row.run_attempt : row.run_attempt - 1;
      if (!attempt) continue;
      return readAttempt(request, row, attempt, jobName, run, sha);
    }
    // The M2 workflow probes production rather than building main. Its manual
    // staging variant skips the production-only certificate step.
    if (m2 && row.event !== 'schedule') {
      if (!Number.isSafeInteger(row.id)) return missing;
      const response = await request(
        `runs/${row.id}/jobs?filter=latest&per_page=100`
      );
      if (!response.ok) return unavailable(response);
      const { jobs } = (await response.json()) as { jobs: { steps?: Row[] }[] };
      const step = jobs
        .flatMap(j => j.steps ?? [])
        .find(s => s.name === 'Canonical artist profile certificate');
      if (step?.conclusion === 'skipped') continue;
      if (
        !step ||
        (run.conclusion === 'success' && step.conclusion !== 'success')
      )
        return missing;
    }
    return { status: 'observed', run };
  }
  return missing;
}

const unavailable = (response: Response) => ({
  status: 'unavailable' as const,
  reason: `GitHub API error (${response.status}).`,
});

type RequestAction = (path: string) => Promise<Response>;
async function readAttempt(
  request: RequestAction,
  row: Row,
  attempt: number,
  jobName: string,
  run: WorkflowRunReceipt,
  sha: string
): Promise<WorkflowRunRead> {
  const jobs = await request(
    `runs/${row.id}/attempts/${attempt}/jobs?per_page=100`
  );
  if (!jobs.ok) return unavailable(jobs);
  const { jobs: items } = (await jobs.json()) as { jobs: Row[] };
  const conclusion = jobConclusion(items, jobName, run.conclusion);

  const matches = items.filter(job => job.name === jobName);
  const job = matches[0];
  if (conclusion !== 'success')
    return {
      status: 'observed',
      run: {
        ...run,
        conclusion,
        createdAt:
          typeof job?.completed_at === 'string'
            ? job.completed_at
            : run.createdAt,
      },
    };
  if (
    matches.length !== 1 ||
    job.run_id !== row.id ||
    job.run_attempt !== attempt
  )
    return missing;

  return readArtifact(request, Number(row.id), job, run, sha);
}
async function readArtifact(
  request: RequestAction,
  runId: number,
  job: Row,
  run: WorkflowRunReceipt,
  sha: string
): Promise<WorkflowRunRead> {
  const name = 'journey-evidence-' + sha;
  const artifacts = await request(
    `runs/${runId}/artifacts?name=${name}&per_page=100`
  );
  if (!artifacts.ok) return unavailable(artifacts);
  const payload = (await artifacts.json()) as {
    artifacts: Array<{
      id: number;
      name: string;
      expired: boolean;
      workflow_run?: { id: number; head_sha: string };
    }>;
  };
  const found = payload.artifacts.filter(
    item =>
      item.name === name &&
      item.expired === false &&
      item.workflow_run?.head_sha === sha &&
      item.workflow_run.id === runId
  );
  if (found.length !== 1 || !Number.isSafeInteger(found[0].id)) return missing;
  const download = await request('artifacts/' + found[0].id + '/zip');
  if (!download.ok) return unavailable(download);
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await download.arrayBuffer());
  const start = Date.parse(String(job.started_at)),
    end = Date.parse(String(job.completed_at));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return missing;
  let observedAt = '';
  for (const journey of ['auth', 'billing']) {
    const doc = zip.file('journey-evidence-' + journey + '.json');
    if (!doc) return missing;
    const proof = JSON.parse(await doc.async('string'));
    if (
      proof.runId !== String(runId) ||
      validateEvidence(proof, journey, { candidateSha: sha }, Date.now()).length
    )
      return missing;
    const completed = Date.parse(proof.completedAt);
    if (completed < start || completed > end) return missing;
    if (!observedAt || completed < Date.parse(observedAt))
      observedAt = proof.completedAt;
  }
  return {
    status: 'observed',
    run: { ...run, conclusion: 'success', createdAt: observedAt },
  };
}
