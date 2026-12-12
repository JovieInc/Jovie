export const SHA_PATTERN = /^[0-9a-f]{40}$/;
export const CONTROLLER_PATH = '.github/workflows/production-controller.yml';

export function positiveInteger(value) {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function exactString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function isProvenDescendant(readJson, repo, sha, head) {
  const comparison = readJson(`repos/${repo}/compare/${sha}...${head}`);
  return comparison?.status === 'ahead' && comparison?.behind_by === 0;
}

export function proveDescendantHeads(readJson, repo, sha, runs) {
  const heads = new Set(
    runs
      .filter(run => run?.path === CONTROLLER_PATH)
      .map(run => run.head_sha)
      .filter(head => SHA_PATTERN.test(head ?? '') && head !== sha)
  );
  return [...heads].filter(head =>
    isProvenDescendant(readJson, repo, sha, head)
  );
}

export function sameInteger(left, right) {
  const leftNumber = positiveInteger(left);
  const rightNumber = positiveInteger(right);
  return leftNumber !== null && leftNumber === rightNumber;
}

// #18844's starvation bound lets a controller run for a newer main head keep
// the lease and deploy its ancestor generation. Such a run binds only when the
// live compare API proved the marker SHA is a strict ancestor of its head.
function headBinds(headSha, context) {
  return (
    headSha === context.sha || context.descendantHeads?.has(headSha) === true
  );
}

export function validateControllerRun(run, context, attempt) {
  if (!run || typeof run !== 'object') return false;
  return (
    sameInteger(run.id, context.controllerRun) &&
    sameInteger(run.run_attempt, attempt) &&
    sameInteger(run.workflow_id, context.controllerWorkflowId) &&
    run.path === CONTROLLER_PATH &&
    headBinds(run.head_sha, context) &&
    run.head_branch === 'main' &&
    run.head_repository?.full_name === context.repo &&
    (run.event === 'workflow_run' ||
      (context.configGeneration &&
        run.event === 'workflow_dispatch' &&
        run.head_sha === context.sha)) &&
    exactString(run.status) !== null &&
    (typeof run.conclusion === 'string' || run.conclusion === null)
  );
}

export function validateControllerJob(job, context, attempt) {
  if (!job || typeof job !== 'object') return false;
  return (
    positiveInteger(job.id) !== null &&
    sameInteger(job.run_id, context.controllerRun) &&
    sameInteger(job.run_attempt, attempt) &&
    headBinds(job.head_sha, context) &&
    job.head_branch === 'main' &&
    exactString(job.name) !== null &&
    exactString(job.status) !== null &&
    (typeof job.conclusion === 'string' || job.conclusion === null)
  );
}
