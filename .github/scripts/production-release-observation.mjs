import {
  CONTROLLER_PATH,
  positiveInteger,
  SHA_PATTERN,
  sameInteger,
  validateControllerJob,
} from './production-controller-attempt-identity.mjs';
import {
  CONTROLLER_PROMOTE_JOB,
  CONTROLLER_ROLLBACK_SUFFIX,
  CONTROLLER_VERIFIED_JOB,
  validateMarkerPayload,
} from './production-marker-state.mjs';

export function observeProductionAttempt({
  repository,
  run,
  attempt,
  jobs,
  provenance,
  marker = null,
}) {
  const { headSha: sha, id: runId } = run;
  const unknown = { state: 'unknown', promotion: null, verification: null };
  const context = { sha, controllerRun: runId };
  if (
    !SHA_PATTERN.test(sha ?? '') ||
    run.workflowPath !== CONTROLLER_PATH ||
    run.event !== 'workflow_run' ||
    run.headBranch !== 'main' ||
    run.headRepository?.toLowerCase() !== repository.toLowerCase() ||
    !jobs.every(job => validateControllerJob(job, context, attempt))
  )
    return unknown;

  const promoteJobs = jobs.filter(job => job.name === CONTROLLER_PROMOTE_JOB);
  const verifiedJobs = jobs.filter(job => job.name === CONTROLLER_VERIFIED_JOB);
  if (promoteJobs.length !== 1 || verifiedJobs.length > 1) return unknown;
  const steps = (job, name) =>
    (job?.steps ?? []).filter(step => step.name === name);
  const promoteSteps = steps(
    promoteJobs[0],
    'Promote staged production deployment'
  );
  const promote = promoteSteps[0];
  if (promoteSteps.length > 1) return unknown;
  if (!promote && promoteJobs[0].conclusion === 'success') return unknown;
  if (!promote || promote.conclusion !== 'success') {
    if (
      marker &&
      !(
        marker.payload?.deploymentId === 'not-applicable' &&
        validateMarkerPayload(marker.payload, context, {
          workflowRunId: runId,
        }) &&
        sameInteger(marker.payload.controllerAttempt, attempt)
      )
    )
      return unknown;
    return { ...unknown, state: 'not-promoted' };
  }

  const artifactBinds = (artifact, name) =>
    artifact?.name === name &&
    artifact.expired === false &&
    positiveInteger(artifact.id) !== null &&
    sameInteger(artifact.workflow_run?.id, runId) &&
    sameInteger(artifact.workflow_run?.repository_id, run.repositoryId) &&
    sameInteger(artifact.workflow_run?.head_repository_id, run.repositoryId) &&
    artifact.workflow_run?.head_sha === sha &&
    artifact.workflow_run?.head_branch === 'main';
  const deployment = provenance?.payload?.deployment;
  if (
    !artifactBinds(
      provenance?.artifact,
      `production-input-provenance-${sha}-${attempt}`
    ) ||
    provenance.payload.schema !== 'jovie.production-inputs/v1' ||
    provenance.payload.phase !== 'deployment-bound' ||
    provenance.payload.sourceSha !== sha ||
    deployment?.target !== 'production' ||
    deployment.readyState !== 'READY' ||
    !/^dpl_[A-Za-z0-9]+$/.test(deployment.id ?? '') ||
    !Number.isFinite(Date.parse(promote.completed_at))
  )
    return unknown;

  const identity = {
    repository,
    sha,
    runId,
    attempt,
    deploymentId: deployment.id,
  };
  const promotion = {
    ...identity,
    at: promote.completed_at,
    receipt: `https://github.com/${repository}/actions/runs/${runId}/job/${promoteJobs[0].id}`,
  };
  const result = { state: 'promoted', promotion, verification: null };
  const verified = verifiedJobs[0];
  const uploads = steps(verified, 'Preserve exact verified-generation marker');
  if (
    !marker &&
    (verified?.conclusion !== 'success' || uploads[0]?.conclusion === 'skipped')
  )
    return result;
  const name = marker?.artifact?.name;
  if (
    ![
      `production-generation-verified-${sha}`,
      `production-generation-verified-recovery-${sha}`,
    ].includes(name) ||
    !artifactBinds(marker.artifact, name) ||
    !validateMarkerPayload(marker.payload, context, { workflowRunId: runId }) ||
    !sameInteger(marker.payload.controllerAttempt, attempt) ||
    marker.payload.deploymentId !== deployment.id ||
    verified?.conclusion !== 'success' ||
    uploads.length !== 1 ||
    uploads[0].conclusion !== 'success' ||
    !(Date.parse(marker.artifact.created_at) >= Date.parse(promotion.at)) ||
    jobs.some(
      job =>
        job.name.endsWith(CONTROLLER_ROLLBACK_SUFFIX) &&
        job.conclusion !== 'skipped'
    )
  )
    return { ...result, state: 'unknown' };

  return {
    ...result,
    state: 'verified',
    verification: {
      ...identity,
      at: marker.artifact.created_at,
      receipt: `https://github.com/${repository}/actions/runs/${runId}/artifacts/${marker.artifact.id}`,
    },
  };
}
