import { createHash, createPrivateKey } from 'node:crypto';
import { isIP } from 'node:net';

/** Byte-stable canonical JSON; Summer verifies signed host reads with the same form. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}
export const GEM_LINEAR_ADMISSION_CONTRACT =
  'gem-linear-admission/2026-10-16.1';
export const LEGACY_GOVERNOR_FENCE_SET_CONTRACT =
  'summer.legacy-governor-fence-set/2026-10-16.1';
const LEGACY_GOVERNOR_FAMILIES = [
  ['agent-ready', 'summer-backlog-governor:agent-ready:'],
  ['unscoped', 'summer-backlog-governor:'],
  ['devin', 'summer-backlog-governor:devin:'],
];
const exactKeys = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));

/** Exact negative acknowledgments only; this never proves generic writer drain. */
export function validLegacyGovernorFenceSet(fence, issueIdentifier, issueId) {
  if (
    typeof issueIdentifier !== 'string' ||
    typeof issueId !== 'string' ||
    !/^JOV-[1-9][0-9]{0,6}$/.test(issueIdentifier) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      issueId ?? ''
    ) ||
    !exactKeys(fence, [
      'status',
      'contract',
      'issueIdentifier',
      'issueId',
      'idempotencyKey',
      'dispatchPath',
      'authorizesTransition',
      'fenceSetContract',
      'families',
    ]) ||
    fence.status !== 'fenced' ||
    fence.contract !== GEM_LINEAR_ADMISSION_CONTRACT ||
    fence.issueIdentifier !== issueIdentifier ||
    fence.issueId !== issueId ||
    fence.authorizesTransition !== false ||
    fence.fenceSetContract !== LEGACY_GOVERNOR_FENCE_SET_CONTRACT ||
    !Array.isArray(fence.families) ||
    fence.families.length !== LEGACY_GOVERNOR_FAMILIES.length
  )
    return false;
  return LEGACY_GOVERNOR_FAMILIES.every(([family, prefix], index) => {
    const entry = fence.families[index];
    const key = createHash('sha256')
      .update(prefix + issueIdentifier)
      .digest('hex');
    const path = `summer-company/linear-transitions/${key}/dispatch.json`;
    return (
      exactKeys(entry, [
        'family',
        'status',
        'idempotencyKey',
        'dispatchPath',
        'authorizesTransition',
      ]) &&
      entry.family === family &&
      entry.status === 'fenced' &&
      entry.authorizesTransition === false &&
      entry.idempotencyKey === key &&
      entry.dispatchPath === path &&
      (index !== 0 ||
        (fence.idempotencyKey === key && fence.dispatchPath === path))
    );
  });
}

/** This is a current storage observation, never an admission grant or a proof
 * that generic HTTP writers have drained. Held/partial observations stay held. */
export function validWorkflowDrainObservation(value, nowMs = Date.now()) {
  if (
    !value ||
    value.schema !== 'summer.workflow-drain-observation/v1' ||
    value.api !== 'eve0.47.7:world.runs.list:canonical-storage' ||
    value.authorizesTransition !== false ||
    value.authorizesDispatch !== false ||
    value.genericWriterDrain !== 'unverified' ||
    !['observed', 'held'].includes(value.status) ||
    typeof value.complete !== 'boolean' ||
    typeof value.observedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.observedAt)) ||
    nowMs - Date.parse(value.observedAt) < -1000 ||
    nowMs - Date.parse(value.observedAt) > 15_000
  )
    return false;
  if (value.status === 'held') return value.complete === false;
  const identity = value.identity,
    counts = value.counts,
    pages = value.pagination;
  if (
    value.complete !== true ||
    identity?.projectId !== 'prj_LaVQva346cjp5XfrbAIIQUln7tPH' ||
    identity?.teamId !== 'team_bpNDbti6srVLYPKdmQLu4UgT' ||
    identity?.environment !== 'production' ||
    !/^[a-f0-9]{40}$/.test(identity?.sourceRevision ?? '') ||
    !/^dpl_[A-Za-z0-9_-]{1,160}$/.test(identity?.deploymentId ?? '') ||
    identity?.providerOwnerReadback !== 'separate-required' ||
    !Array.isArray(value.holds) ||
    value.holds.length !== 0 ||
    !Array.isArray(value.runs) ||
    ![
      'pending',
      'running',
      'currentDeployment',
      'oldDeployment',
      'unknownLineage',
    ].every(key => Number.isInteger(counts?.[key]) && counts[key] >= 0) ||
    counts.oldDeployment !== 0 ||
    counts.unknownLineage !== 0 ||
    counts.pending + counts.running !== value.runs.length ||
    counts.currentDeployment !== value.runs.length ||
    pages?.complete !== true ||
    pages.maxPagesPerStatus !== 4 ||
    ![100, 1000].includes(pages.pageSize) ||
    !['pendingPages', 'runningPages'].every(
      key => Number.isInteger(pages[key]) && pages[key] >= 1 && pages[key] <= 4
    ) ||
    !['not-reported', 'reported'].includes(value.retention?.status) ||
    value.retention?.basis !==
      'pinned-canonical-current-nonterminal-storage-contract' ||
    value.retention?.scope !== 'current-nonterminal-storage' ||
    value.retention?.historicalCoverage !== 'not-claimed' ||
    !Array.isArray(value.retention?.windows)
  )
    return false;
  const seen = new Set();
  for (const run of value.runs) {
    if (
      !/^wrun_[A-Za-z0-9_-]{1,160}$/.test(run?.runId ?? '') ||
      seen.has(run.runId) ||
      !['pending', 'running'].includes(run.status) ||
      run.deploymentId !== identity.deploymentId ||
      typeof run.workflowName !== 'string' ||
      !run.workflowName ||
      !Number.isFinite(Date.parse(run.createdAt)) ||
      !Number.isFinite(Date.parse(run.updatedAt))
    )
      return false;
    seen.add(run.runId);
  }
  return (
    value.runs.filter(run => run.status === 'pending').length ===
      counts.pending &&
    value.runs.filter(run => run.status === 'running').length === counts.running
  );
}

export function validJevTriageAssessment(value) {
  return Boolean(
    value &&
      value.schema === 'summer.jev-triage/v1' &&
      value.model === 'typesafe-ai/jev' &&
      ['decided', 'ambiguous', 'unavailable'].includes(value.status) &&
      typeof value.category === 'string' &&
      value.category.length > 0 &&
      value.category.length <= 128 &&
      typeof value.reason === 'string' &&
      value.reason.length > 0 &&
      value.reason.length <= 2000 &&
      typeof value.assessmentKey === 'string' &&
      value.assessmentKey.length > 0 &&
      value.assessmentKey.length <= 200 &&
      typeof value.confidence === 'number' &&
      Number.isFinite(value.confidence) &&
      value.confidence >= 0 &&
      value.confidence <= 1 &&
      (value.status === 'decided'
        ? ['Todo', 'Backlog'].includes(value.destination) &&
          Number.isInteger(value.priority) &&
          value.priority >= 1 &&
          value.priority <= 4
        : value.destination === null && value.priority === null)
  );
}

export function summerAssessmentConfig(environment = process.env) {
  const origin = new URL(environment.SUMMER_BOTTLENECK_ORIGIN ?? '');
  if (
    origin.protocol !== 'https:' ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    origin.username ||
    origin.password ||
    origin.port ||
    origin.hostname === 'localhost' ||
    isIP(origin.hostname) !== 0
  )
    throw new Error('summer-triage-origin-invalid');
  const keyId = environment.SUMMER_BOTTLENECK_SYMPHONY_OUTCOME_SIGNING_KEY_ID;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(keyId ?? ''))
    throw new Error('summer-triage-key-id-invalid');
  const privateKey = createPrivateKey(
    environment.SUMMER_BOTTLENECK_SYMPHONY_OUTCOME_SIGNING_PRIVATE_KEY ?? ''
  );
  if (privateKey.asymmetricKeyType !== 'ed25519')
    throw new Error('summer-triage-signing-key-invalid');
  return { origin: origin.origin, keyId, privateKey };
}

/**
 * Symphony triage-assessments route retired 2026-12-29 (JOV-18544). Callers
 * must not fetch it; this named 410 is the contract so Triage continues
 * locally and Backlog holds without retry.
 */
export async function requestSummerAssessment(_delivery, _options) {
  throw new Error('summer-triage-assessment-http-410');
}
