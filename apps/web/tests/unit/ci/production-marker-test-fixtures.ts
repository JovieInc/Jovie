export const sha = 'a'.repeat(40);
export const repo = 'jovylabs/jovie';
export const workflowId = 123;
export const controllerRun = 456;

export function run(
  attempt: number,
  status: string,
  conclusion: string | null
) {
  return {
    id: controllerRun,
    run_attempt: attempt,
    workflow_id: workflowId,
    path: '.github/workflows/production-controller.yml',
    head_sha: sha,
    head_branch: 'main',
    head_repository: { full_name: repo },
    event: 'workflow_run',
    status,
    conclusion,
  };
}

export function job(
  name: string,
  attempt: number,
  status: string,
  conclusion: string | null
) {
  return {
    id: attempt * 1000 + name.length,
    name,
    run_id: controllerRun,
    run_attempt: attempt,
    head_sha: sha,
    head_branch: 'main',
    status,
    conclusion,
  };
}

export function earlyCoalescedJobs() {
  return [
    job('Coalesce release wave', 1, 'completed', 'success'),
    ...[
      'Authorize fleet deployment state',
      'Authorize exact main CI evidence',
      'Production Release',
      'Post-Deploy Smoke (Production)',
      'Lighthouse CI (Production)',
      'Post-Deploy Auth Smoke (Production)',
      'Production Verified',
    ].map(name => job(name, 1, 'completed', 'skipped')),
  ];
}
