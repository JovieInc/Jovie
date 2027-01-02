/**
 * Fail-loud guards for silent factory stalls (emit via factory-failure-event.mjs).
 */
import { STOP_HOLD_LABELS } from './admission-hold-labels.mjs';
import { hasParkMarker } from './auto-ready-provenance.mjs';
import {
  isQuotaDeferredRow,
  isTransientDeferredRow,
} from './automation-liveness-decisions.mjs';
import { buildFactoryFailure } from './factory-failure-event.mjs';
import {
  countGreenEnrollEligible,
  isGreenEnrollEligible,
} from './factory-green-enroll-eligible.mjs';

export const PARKED_GREEN_MAX_DWELL_MS = 48 * 60 * 60 * 1000;
export const QUEUE_FREEZE_STALL_FINGERPRINT =
  'factory-stall-queue-freeze-eligible-greens';
export const PARKED_GREEN_STALL_FINGERPRINT_PREFIX =
  'factory-stall-parked-green-pr-';
export const AUTOMATION_STALE_FINGERPRINT_PREFIX =
  'factory-stall-automation-stale-';

const EXPLICIT_HOLDS = new Set(STOP_HOLD_LABELS);

function truthyFreeze(value) {
  return value === '1' || value === 1 || value === true;
}

/**
 * @param {{ queueFreeze?: string | number | boolean, eligibleGreenCount: number, link: string, firstSeen?: string }} input
 */
export function buildQueueFreezeStallEvent({
  queueFreeze,
  eligibleGreenCount,
  link,
  firstSeen,
}) {
  if (!truthyFreeze(queueFreeze) || eligibleGreenCount <= 0) return null;
  return buildFactoryFailure({
    source: 'merge-queue-green-enroll:queue-freeze',
    severity: 'P1',
    owner: 'gem',
    link,
    firstSeen,
    fingerprint: QUEUE_FREEZE_STALL_FINGERPRINT,
    needsTim: false,
    detail: `QUEUE_FREEZE=1 while ${eligibleGreenCount} PR(s) are eligible for green enroll; lift with gh variable set QUEUE_FREEZE --body 0 -R JovieInc/Jovie (see .github/MERGE_QUEUE.md).`,
  });
}

function hasExplicitHoldLabel(pr) {
  return (pr?.labels?.nodes ?? []).some(row =>
    EXPLICIT_HOLDS.has(String(row?.name ?? '').toLowerCase())
  );
}

/**
 * Ready, CLEAN, park-marker PRs past dwell without an explicit stop hold.
 * @param {{ pr: object, greenAtMs?: number | null, nowMs?: number }} row
 */
export function parkedGreenStallReason({ pr, greenAtMs, nowMs = Date.now() }) {
  if (!pr || pr.isDraft || pr.isInMergeQueue) return null;
  if (String(pr.mergeStateStatus ?? '') !== 'CLEAN') return null;
  if (!hasParkMarker(pr.body)) return null;
  if (hasExplicitHoldLabel(pr)) return null;
  if (pr.labels?.pageInfo?.hasNextPage) return null;
  const updatedMs = Date.parse(pr.updatedAt ?? '');
  const dwellStart =
    Number.isFinite(greenAtMs) && greenAtMs > 0
      ? Math.max(greenAtMs, Number.isFinite(updatedMs) ? updatedMs : 0)
      : updatedMs;
  if (!Number.isFinite(dwellStart)) return null;
  const dwellMs = nowMs - dwellStart;
  if (dwellMs <= PARKED_GREEN_MAX_DWELL_MS) return null;
  return { dwellMs, dwellStart };
}

/**
 * @param {{ prs: object[], greenAtByNumber?: Map<number, number>, nowMs?: number, link: string, firstSeen?: string }} input
 */
export function buildParkedGreenStallEvents({
  prs,
  greenAtByNumber = new Map(),
  nowMs = Date.now(),
  link,
  firstSeen,
}) {
  const events = [];
  for (const pr of prs ?? []) {
    const reason = parkedGreenStallReason({
      pr,
      greenAtMs: greenAtByNumber.get(Number(pr.number)),
      nowMs,
    });
    if (!reason) continue;
    const hours = Math.round(reason.dwellMs / (60 * 60 * 1000));
    events.push(
      buildFactoryFailure({
        source: 'merge-queue-green-enroll:parked-green-dwell',
        severity: 'P1',
        owner: 'gem',
        link,
        firstSeen,
        fingerprint: `${PARKED_GREEN_STALL_FINGERPRINT_PREFIX}${pr.number}`,
        needsTim: false,
        detail: `PR #${pr.number} is CLEAN and green with jovie-auto-ready: park for ~${hours}h without an explicit stop hold (hold/gated/incident/queue-deferred); remove the park marker or add a documented hold.`,
      })
    );
  }
  return events;
}

export function buildEnqueueGuardEvents({
  queueFreeze,
  prs,
  greenAtByNumber,
  nowMs,
  link,
  firstSeen,
}) {
  const eligibleGreenCount = countGreenEnrollEligible(prs);
  const freeze = buildQueueFreezeStallEvent({
    queueFreeze,
    eligibleGreenCount,
    link,
    firstSeen,
  });
  const parked = buildParkedGreenStallEvents({
    prs,
    greenAtByNumber,
    nowMs,
    link,
    firstSeen,
  });
  return [freeze, ...parked].filter(Boolean);
}

/**
 * @param {{ results: object[] }} report
 */
export function staleAutomationRows(report) {
  return (report?.results ?? []).filter(row => {
    if (row.status !== 'stale') return false;
    if (isQuotaDeferredRow(row) || isTransientDeferredRow(row)) return false;
    return true;
  });
}

/**
 * @param {{ results: object[] }} report
 * @param {{ link: string, firstSeen?: string }} context
 */
export function buildAutomationStaleStallEvents(report, { link, firstSeen }) {
  return staleAutomationRows(report).map(row =>
    buildFactoryFailure({
      source: `automation-liveness:${row.id}`,
      severity: row.critical ? 'P1' : 'P2',
      owner: row.owner ?? 'jovie-ci',
      link,
      firstSeen,
      fingerprint: `${AUTOMATION_STALE_FINGERPRINT_PREFIX}${row.id}`,
      needsTim: false,
      detail: `${row.id} silent for ${row.ageMinutes ?? '?'}m over ${row.budgetMinutes ?? row.maxStalenessMinutes ?? '?'}m (${row.reason ?? 'stale'})`,
    })
  );
}

/** @param {object[]} prs */
export function summarizeEligibleForFreeze(prs) {
  return (prs ?? [])
    .filter(pr => isGreenEnrollEligible(pr))
    .map(pr => pr.number);
}
