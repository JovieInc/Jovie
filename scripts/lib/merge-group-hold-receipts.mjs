// Receipts from the hold-failed-revision job, read by victim rearm and the
// enroll job's ejection re-enroll.
//
// failure_receipt names a revision whose merge-group failure the hold
// persisted. failure_deferral names one it classified as the source's own but
// skipped (structural-source-unproven): main() emits no failure_receipt for a
// skipped run, so victim rearm saw no failure owner and re-enqueued the failed
// head as a base-branch victim 34 s after ejection (#28504 run 49158504975,
// #28706 run 49289335574). The deferral is also persisted as a head-scoped
// status, because ejection re-enroll runs on later wakes that carry no job
// output. A deferred head stays out of both automatic paths until a new head
// or a person enqueues it.
import { appendFileSync } from 'node:fs';

export const FAILURE_HOLD_SCHEMA = 'jovie-merge-group-failure-hold/v1';
export const FAILURE_HOLD_CONTEXT = 'jovie-queue-failure-hold/v1';
export const FAILURE_DEFERRAL_SCHEMA = 'jovie-merge-group-failure-deferral/v1';
export const FAILURE_DEFERRAL_CONTEXT = 'jovie-queue-failure-deferral/v1';
export const DEFERRED_FAILURE_REASONS = Object.freeze([
  'structural-source-unproven',
]);

const SHA = /^[0-9a-f]{40}$/;
const FAILURE_DESCRIPTION =
  /^class=(deterministic-source|retryable-product|transient-infrastructure|unclassified);n=([1-9][0-9]*);run=([1-9][0-9]*);try=([1-9][0-9]*)$/;
const BASE_BRANCH_DESCRIPTION =
  /^class=base-branch;n=([1-9][0-9]*);run=([1-9][0-9]*);try=([1-9][0-9]*);main=([0-9a-f]{40})$/;
const DEFERRAL_DESCRIPTION =
  /^deferred=([a-z-]+);pr=([1-9][0-9]*);run=([1-9][0-9]*);try=([1-9][0-9]*)$/;
const TRUSTED_WRITERS = new Set(
  [
    'jovie-bot',
    'jovie-ci-lane',
    'jovie-symphony-lane',
    'jovie-agents-lane',
  ].flatMap(login => [login, `${login}[bot]`])
);
const positive = value => Number.isSafeInteger(value) && value > 0;

function parse(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * The failure-hold job's receipt names the exact revision whose merge group
 * failed, with its retry disposition. Absent or unparsable receipts name none.
 * @returns {{ prNumber: number, headSha: string, retryDisposition: string } | null}
 */
export function heldRevisionFromReceipt(raw, repository) {
  const receipt = parse(raw);
  if (
    receipt?.schema !== FAILURE_HOLD_SCHEMA ||
    receipt.repository !== repository ||
    typeof receipt.retryDisposition !== 'string' ||
    !Number.isSafeInteger(receipt.prNumber) ||
    !SHA.test(String(receipt.sourceHeadSha ?? ''))
  ) {
    return null;
  }
  return {
    prNumber: receipt.prNumber,
    headSha: receipt.sourceHeadSha,
    retryDisposition: receipt.retryDisposition,
  };
}

/** The deferral for a skipped hold result, or null when none applies. */
export function failureDeferralReceipt(result) {
  if (
    result?.skipped !== true ||
    result.schema !== FAILURE_HOLD_SCHEMA ||
    !DEFERRED_FAILURE_REASONS.includes(result.reason) ||
    typeof result.repository !== 'string' ||
    typeof result.classification !== 'string' ||
    ![result.prNumber, result.workflowRunId, result.workflowRunAttempt].every(
      positive
    ) ||
    !SHA.test(String(result.sourceHeadSha ?? ''))
  ) {
    return null;
  }
  return {
    schema: FAILURE_DEFERRAL_SCHEMA,
    repository: result.repository,
    prNumber: result.prNumber,
    sourceHeadSha: result.sourceHeadSha,
    workflowRunId: result.workflowRunId,
    workflowRunAttempt: result.workflowRunAttempt,
    classification: result.classification,
    reason: result.reason,
  };
}

export function failureDeferralStatus(deferral) {
  return {
    sha: deferral.sourceHeadSha,
    context: FAILURE_DEFERRAL_CONTEXT,
    state: 'success',
    description: `deferred=${deferral.reason};pr=${deferral.prNumber};run=${deferral.workflowRunId};try=${deferral.workflowRunAttempt}`,
    targetUrl: `https://github.com/${deferral.repository}/actions/runs/${deferral.workflowRunId}`,
  };
}

/**
 * Emits the deferral for the same run's rearm and enroll jobs, then persists
 * it on the head for later wakes. A failed status write is reported, not
 * fatal: the job output still defers this run's automatic paths.
 */
export async function writeFailureDeferral(result, outputPath, writeStatus) {
  const deferral = failureDeferralReceipt(result);
  if (!deferral) return null;
  if (outputPath)
    appendFileSync(
      outputPath,
      `failure_deferral=${JSON.stringify(deferral)}\n`
    );
  try {
    await writeStatus?.(failureDeferralStatus(deferral));
  } catch (error) {
    process.stdout.write(
      `::warning title=failure deferral not persisted::#${deferral.prNumber}: ${error instanceof Error ? error.message : String(error)}\n`
    );
  }
  return deferral;
}

/** @returns {{ prNumber: number, headSha: string, reason: string } | null} */
export function deferredRevisionFromReceipt(raw, repository) {
  const receipt = parse(raw);
  if (
    receipt?.schema !== FAILURE_DEFERRAL_SCHEMA ||
    receipt.repository !== repository ||
    !DEFERRED_FAILURE_REASONS.includes(receipt.reason) ||
    !positive(receipt.prNumber) ||
    !SHA.test(String(receipt.sourceHeadSha ?? ''))
  ) {
    return null;
  }
  return {
    prNumber: receipt.prNumber,
    headSha: receipt.sourceHeadSha,
    reason: receipt.reason,
  };
}

function parseFailureDescription(description) {
  const base = BASE_BRANCH_DESCRIPTION.exec(description);
  if (base) {
    return {
      classification: 'base-branch',
      failureNumber: Number(base[1]),
      runId: Number(base[2]),
      runAttempt: Number(base[3]),
      mainSha: base[4],
    };
  }
  const match = FAILURE_DESCRIPTION.exec(description);
  if (!match) return null;
  return {
    classification: match[1],
    failureNumber: Number(match[2]),
    runId: Number(match[3]),
    runAttempt: Number(match[4]),
    mainSha: null,
  };
}

export function actionsRunId(targetUrl, repository) {
  const prefix = `https://github.com/${repository}/actions/runs/`;
  if (typeof targetUrl !== 'string' || !targetUrl.startsWith(prefix))
    return null;
  const suffix = targetUrl.slice(prefix.length);
  return /^[1-9][0-9]*$/.test(suffix) ? Number(suffix) : null;
}

/** A failure hold on the head, trusted only from a lane bot and bound to its run. */
export function parseTrustedFailureStatus(status, repository) {
  if (
    status?.context !== FAILURE_HOLD_CONTEXT ||
    String(status?.state ?? '').toLowerCase() !== 'success'
  ) {
    return null;
  }
  const creator = status.creator;
  if (
    (creator?.type ?? creator?.__typename) !== 'Bot' ||
    !TRUSTED_WRITERS.has(creator?.login)
  ) {
    return null;
  }
  const parsed = parseFailureDescription(String(status.description ?? ''));
  if (!parsed) return null;
  const targetRunId = actionsRunId(
    status.target_url ?? status.targetUrl,
    repository
  );
  if (targetRunId !== parsed.runId) return null;
  return {
    ...parsed,
    targetUrl: status.target_url ?? status.targetUrl,
  };
}

/**
 * True when the newest trusted failure hold among a head's statuses, from any
 * run, is deterministic-source: only a new head can pass.
 */
export function deterministicSourceHeld(statuses, repository) {
  let newest = null;
  for (const status of statuses) {
    const hold = parseTrustedFailureStatus(status, repository);
    if (!hold) continue;
    const at = Date.parse(status.created_at) || 0;
    if (!newest || at > newest.at) newest = { at, hold };
  }
  return newest?.hold.classification === 'deterministic-source';
}

/** A deferral status on the head, trusted only from a lane bot and bound to its run. */
export function parseTrustedDeferralStatus(status, repository) {
  const creator = status?.creator;
  const match = DEFERRAL_DESCRIPTION.exec(String(status?.description ?? ''));
  if (
    status?.context !== FAILURE_DEFERRAL_CONTEXT ||
    String(status?.state ?? '').toLowerCase() !== 'success' ||
    (creator?.type ?? creator?.__typename) !== 'Bot' ||
    !TRUSTED_WRITERS.has(creator?.login) ||
    !match ||
    !DEFERRED_FAILURE_REASONS.includes(match[1]) ||
    (status.target_url ?? status.targetUrl) !==
      `https://github.com/${repository}/actions/runs/${match[3]}`
  ) {
    return null;
  }
  return {
    prNumber: Number(match[2]),
    reason: match[1],
    runId: Number(match[3]),
  };
}

/**
 * The deferral binding this exact PR head: the same run's direct receipt, or a
 * trusted status among the head's statuses (read by ref, so head-scoped).
 */
export function deferredFailure({
  receipt = undefined,
  statuses,
  repository,
  prNumber,
  headSha,
}) {
  const direct = deferredRevisionFromReceipt(receipt, repository);
  if (direct?.prNumber === prNumber && direct.headSha === headSha)
    return direct;
  for (const status of Array.isArray(statuses) ? statuses : []) {
    const persisted = parseTrustedDeferralStatus(status, repository);
    if (persisted?.prNumber === prNumber) return { ...persisted, headSha };
  }
  return null;
}
