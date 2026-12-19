import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  positiveInteger,
  SHA_PATTERN,
  sameInteger,
} from './production-controller-attempt-identity.mjs';

const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]+$/;

export function validateEquivalenceMarker(payload) {
  const lease = payload.aliasLeaseSource;
  return (
    payload.deploymentId === 'not-applicable' &&
    SHA_PATTERN.test(payload.deploymentBaseSha ?? '') &&
    (lease === undefined ||
      (DEPLOYMENT_ID.test(lease?.deploymentId ?? '') &&
        positiveInteger(lease?.runId) !== null &&
        positiveInteger(lease?.attempt) !== null)) &&
    payload.webEvidenceSha === 'none' &&
    Array.isArray(payload.selectedLanes) &&
    !payload.selectedLanes.includes('web') &&
    payload.authSmoke === 'not-applicable'
  );
}

function aliasLeaseNotInvalidated(repo, run, attempt) {
  if (!positiveInteger(run) || !positiveInteger(attempt)) return false;
  const script = fileURLToPath(
    new URL(
      '../actions/check-production-alias-lease/check-invalidation.sh',
      import.meta.url
    )
  );
  const result = spawnSync('bash', [script, String(run), String(attempt)], {
    env: { ...process.env, GITHUB_REPOSITORY: repo },
    stdio: 'ignore',
  });
  return result.status === 0;
}

export function admitMarkerAliasEvidence(
  result,
  { markers, repo, sha },
  enforce = process.env.PRODUCTION_ALIAS_LEASE_ENFORCE === 'true',
  notInvalidated = aliasLeaseNotInvalidated
) {
  if (result.state === 'verified') {
    const selected = markers.find(
      marker =>
        sameInteger(marker.payload.controllerRun, result.controllerRun) &&
        sameInteger(marker.payload.controllerAttempt, result.controllerAttempt)
    );
    if (!selected) return 'missing_selected_marker';
    const { payload } = selected;
    result.markerArtifactId = selected.artifact.id;
    result.sha = sha;
    result.entryRatchet = payload.entryRatchet ?? null;
    const equivalence = payload.deploymentId === 'not-applicable';
    if (equivalence) {
      result.deploymentBaseSha = payload.deploymentBaseSha;
      result.aliasLeaseSource = payload.aliasLeaseSource ?? null;
    }
    result.aliasLeaseSourceRun =
      result.aliasLeaseSource?.runId ??
      payload.recoveredFromControllerRun ??
      result.controllerRun;
    result.aliasLeaseSourceAttempt =
      result.aliasLeaseSource?.attempt ??
      payload.recoveredFromControllerAttempt ??
      result.controllerAttempt;
  }
  if (!enforce || !['verified', 'recovery_available'].includes(result.state))
    return null;
  if (result.deploymentId === 'not-applicable' && !result.aliasLeaseSource)
    return 'production_alias_lease_equivalence_unbound';
  return notInvalidated(
    repo,
    result.aliasLeaseSourceRun ?? result.controllerRun,
    result.aliasLeaseSourceAttempt ?? result.controllerAttempt
  )
    ? null
    : 'production_alias_lease_invalidation_unproven';
}
