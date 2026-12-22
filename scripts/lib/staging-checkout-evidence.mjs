import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { completeRunListing } from '../../.github/scripts/staging-release-source.mjs';
import { withGithubEvidence } from './prod-cert-preview-target.mjs';

const WORKFLOW_PATH = '.github/workflows/staging-checkout-certification.yml';
const TRACKS = Object.freeze(['paid', 'controls']);
const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const STATUSES = Object.freeze(['success', 'failure', 'cancelled', 'skipped']);

function requireProof(condition, reason) {
  if (!condition) throw new Error(reason);
}

/**
 * Find the Checkout evidence that staging-checkout-certification.yml recorded
 * while staging.jov.ie served this exact build (JOV-11623). Only a completed
 * main run of that workflow counts, and its receipt must name the same release
 * SHA, deployment and origin. Evidence for another deployment of the same SHA
 * is ignored. No evidence returns null, which certification reports as blocked.
 */
export function resolveStagingCheckoutEvidence({
  repository,
  target,
  api,
  readArtifact,
}) {
  requireProof(
    repository === 'JovieInc/Jovie' &&
      SHA.test(target?.appSha ?? '') &&
      DEPLOYMENT.test(target?.deploymentId ?? '') &&
      Boolean(target?.origin),
    'Staging Checkout evidence requires the exact release and Preview.'
  );
  const runs = new Map();
  for (const track of TRACKS) {
    const name = `staging-checkout-evidence-${target.appSha}-${track}`;
    const listing = completeRunListing(
      api,
      `repos/${repository}/actions/artifacts?name=${name}&per_page=100`,
      'artifacts',
      'Incomplete staging Checkout evidence listing.'
    );
    for (const artifact of listing.artifacts) {
      if (artifact.name !== name || artifact.expired !== false) continue;
      const runId = artifact.workflow_run?.id;
      const tracks = runs.get(runId) ?? {};
      requireProof(
        Number.isSafeInteger(runId) && !tracks[track],
        'Ambiguous staging Checkout evidence.'
      );
      runs.set(runId, { ...tracks, [track]: artifact });
    }
  }
  for (const [runId, tracks] of [...runs].sort(([a], [b]) => b - a)) {
    const run = api(`repos/${repository}/actions/runs/${runId}`);
    requireProof(
      run?.id === runId &&
        run.path === WORKFLOW_PATH &&
        run.event === 'workflow_run' &&
        run.head_branch === 'main' &&
        SHA.test(run.head_sha ?? '') &&
        run.repository?.full_name === repository &&
        run.head_repository?.full_name === repository,
      'Staging Checkout evidence producer identity mismatch.'
    );
    if (run.status !== 'completed') continue;
    const statuses = {};
    for (const [track, artifact] of Object.entries(tracks)) {
      const receipt = readArtifact(artifact.id, 'receipt.json');
      requireProof(
        receipt?.schema === 'jovie.staging-checkout-evidence/v1' &&
          receipt.appSha === target.appSha &&
          receipt.track === track &&
          receipt.runId === String(runId) &&
          receipt.harnessSha === run.head_sha &&
          STATUSES.includes(receipt.producerIntegrity),
        'Staging Checkout evidence identity mismatch.'
      );
      if (
        receipt.deploymentId === target.deploymentId &&
        receipt.origin === target.origin
      )
        statuses[track] = receipt.producerIntegrity;
    }
    if (Object.keys(statuses).length > 0)
      return { runId: String(runId), harnessSha: run.head_sha, statuses };
  }
  return null;
}

export function runStagingCheckoutEvidence(env = process.env) {
  const target = {
    appSha: env.EXPECTED_COMMIT_SHA,
    deploymentId: env.EXPECTED_DEPLOYMENT_ID,
    origin: env.EXPECTED_ORIGIN,
  };
  const evidence = withGithubEvidence(env, github =>
    resolveStagingCheckoutEvidence({
      repository: env.GITHUB_REPOSITORY,
      target,
      ...github,
    })
  );
  if (!evidence) {
    console.log(
      `::warning::Staging recorded no Checkout evidence for ${target.deploymentId} at ${target.appSha}; its paid and controls checks stay blocked.`
    );
    return null;
  }
  const { paid = '', controls = '' } = evidence.statuses;
  appendFileSync(
    env.GITHUB_OUTPUT,
    `run_id=${evidence.runId}\nharness_sha=${evidence.harnessSha}\npaid_status=${paid}\ncontrols_status=${controls}\n`
  );
  console.log(
    `Staging Checkout evidence for ${target.deploymentId}: run ${evidence.runId}, paid ${paid || 'absent'}, controls ${controls || 'absent'}.`
  );
  return evidence;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    runStagingCheckoutEvidence();
  } catch (error) {
    console.error(
      `::error::${error instanceof Error ? error.message : 'Staging Checkout evidence lookup failed.'}`
    );
    process.exitCode = 1;
  }
}
