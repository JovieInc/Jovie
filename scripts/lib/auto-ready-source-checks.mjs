// api-budget: github-app-core 240/hr - 60 duplicate-skip candidates x 2 pages x 2 eligibility reads at merge priority
import { readFileSync } from 'node:fs';
import { runGh } from '../../packages/api-client/gh.ts';

async function readPage(path, key) {
  const result = await runGh(['api', path], { priority: 'merge' });
  if (result.code !== 0) throw Error('Source proof unavailable');
  const page = JSON.parse(result.stdout);
  if (!Array.isArray(page[key]) || page[key].length !== page.total_count)
    throw Error('Incomplete source evidence');
  return page[key];
}

export async function recoverSourceCheck(
  checks,
  repo,
  number,
  head,
  read = readPage
) {
  const guards = checks.filter(c => c.name === 'Migration Guard');
  const [skip] = guards;
  if (
    guards.length !== 1 ||
    skip.state !== 'SKIPPED' ||
    skip.workflow !== 'Source Validation' ||
    !/^[0-9a-f]{40}$/.test(head)
  )
    return checks;

  const attempts = await read(
    `repos/${repo}/commits/${head}/check-runs?check_name=Migration%20Guard&filter=all&per_page=100`,
    'check_runs'
  );
  const proof = attempts.find(c => c.conclusion === 'success');
  if (!proof) return checks;
  const runs = await read(
    `repos/${repo}/actions/workflows/source-validation.yml/runs?head_sha=${head}&event=pull_request&per_page=100`,
    'workflow_runs'
  );
  const bases = new Set();
  const suites = new Set();
  for (const run of runs) {
    const [pr] = run.pull_requests;
    if (
      run.pull_requests.length !== 1 ||
      pr.number !== number ||
      !/^[0-9a-f]{40}$/.test(pr.base.sha) ||
      run.head_sha !== head ||
      run.event !== 'pull_request' ||
      run.path !== '.github/workflows/source-validation.yml' ||
      run.status !== 'completed' ||
      run.conclusion !== 'success' ||
      !Number.isSafeInteger(run.check_suite_id)
    )
      return checks;
    bases.add(pr.base.sha);
    suites.add(run.check_suite_id);
  }
  if (bases.size !== 1 || suites.size !== runs.length) return checks;
  for (const job of attempts) {
    if (
      job.name !== skip.name ||
      job.app?.slug !== 'github-actions' ||
      job.head_sha !== head ||
      job.status !== 'completed' ||
      !['success', 'skipped'].includes(job.conclusion) ||
      !suites.delete(job.check_suite?.id)
    )
      return checks;
  }
  if (
    suites.size ||
    !skip.link ||
    !attempts.some(
      c => c.details_url === skip.link && c.conclusion === 'skipped'
    )
  )
    return checks;
  console.error(
    `Source Validation: verified Migration Guard job ${proof.id} on ${head}`
  );
  return [
    ...checks,
    {
      name: proof.name,
      workflow: skip.workflow,
      link: proof.details_url,
      bucket: 'pass',
      state: proof.conclusion.toUpperCase(),
      startedAt: proof.started_at,
      completedAt: proof.completed_at,
    },
  ];
}

if (import.meta.main) {
  const [repo, number, head] = process.argv.slice(2);
  const checks = JSON.parse(readFileSync(0, 'utf8'));
  try {
    const result = await recoverSourceCheck(checks, repo, Number(number), head);
    process.stdout.write(JSON.stringify(result));
  } catch {
    console.error('Could not verify duplicate Source Validation check');
    process.exitCode = 1;
  }
}
