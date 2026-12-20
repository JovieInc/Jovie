/**
 * Bounded compounding merge-queue jump policy (Green Enroll is the only writer).
 *
 * `compounding` PRs sort ahead of `priority:marketing` on roster sweeps and may
 * pass `jump: true` on native admission when eligibility passes and the hourly
 * budget allows it.
 *
 * Company-guards pin bumps (`compounding/ci-pin-*`) sort ahead of other
 * compounding work and may jump even when the hourly compounding cap is full.
 *
 * High and critical security PRs (security-fast-track.mjs, JOV-17523) sort
 * ahead of everything, jump regardless of the hourly cap and the young-head
 * anti-starvation window, and an already-queued one re-jumps to the front
 * unless another security jump is ahead of it.
 *
 * Marketing-only PRs (marketing-fast-track.mjs, Tim 2026-12-19) sort after
 * security and CI pin bumps and jump regardless of the hourly cap, but never
 * over a queued security jump. Every required check still gates the merge.
 *
 * The hourly budget is an append-only ledger, not a counter (formal model
 * scripts/formal/models/queue-jump-budget.tla.ts). Each jump appends one
 * commit status (JUMP_EVENT_CONTEXT) on the main commit of the moment BEFORE
 * its enqueue, then reads the ledger back: a capped jump goes ahead only when
 * fewer than MAX_JUMPED charges, of any kind, came before its own (lower
 * status id) within the hour before it. Exempt jumps (security, pins,
 * marketing fast-track, reverts, forced main-red jumps) are charged too but
 * never refused. The old counter
 * lived on main's current SHA, so every merge reset it, two runs overwrote
 * each other's count, and a crash after the enqueue left the jump uncharged.
 */

import { isCiPinBumpPr } from './ci-pin-bump.mjs';
import { isMarketingJumpPr } from './marketing-fast-track.mjs';
import {
  isSecurityJumpPr,
  securityJumpRank,
  securitySeverity,
} from './security-fast-track.mjs';

export { isMarketingJumpPr, isSecurityJumpPr };

export const MARKETING_LABEL = 'priority:marketing';
export const COMPOUNDING_LABEL = 'compounding';
export const PROD_BLOCKING_LABEL = 'prod-blocking';
export const REVERT_LABEL = 'main-red-revert';
export const JUMP_EVENT_CONTEXT = 'jovie-compounding-jump-event/v2';

/** Max authorized `jump: true` admissions per rolling window. */
export const MAX_JUMPED = 2;
/** Rolling window for {@link MAX_JUMPED} (seconds). */
export const JUMP_BATCH_S = 3600;
/**
 * Do not jump over a non-compounding head that has been at position 1 for less
 * than this many seconds (anti-starvation).
 */
export const ANTI_STARVATION_PRODUCT_HEAD_S = 900;

const BUILDING_STATES = new Set(['AWAITING_CHECKS', 'MERGEABLE']);

export function labelNames(pr) {
  const nodes = pr?.labels?.nodes ?? pr?.labels ?? [];
  return nodes.map(item =>
    String(typeof item === 'string' ? item : (item?.name ?? '')).toLowerCase()
  );
}

export function hasLabel(pr, name) {
  const want = String(name).toLowerCase();
  return labelNames(pr).includes(want);
}

export function isCompoundingPr(pr) {
  return (
    hasLabel(pr, COMPOUNDING_LABEL) ||
    isCiPinBumpPr(pr) ||
    hasLabel(pr, PROD_BLOCKING_LABEL) ||
    isSecurityJumpPr(pr) ||
    isMarketingJumpPr(pr)
  );
}

/** Lower sorts earlier on roster sweeps. */
export function intakePriorityRank(pr) {
  if (isSecurityJumpPr(pr)) return -3 + securityJumpRank(pr);
  if (isCiPinBumpPr(pr)) return -1;
  if (isMarketingJumpPr(pr)) return -0.5;
  if (isCompoundingPr(pr)) return 0;
  if (hasLabel(pr, MARKETING_LABEL)) return 1;
  return 2;
}

export function compareIntakeCandidates(a, b) {
  const rankDelta = intakePriorityRank(a) - intakePriorityRank(b);
  if (rankDelta !== 0) return rankDelta;
  const updated =
    String(a.updated_at ?? '').localeCompare(String(b.updated_at ?? '')) ||
    a.number - b.number;
  return updated;
}

/**
 * @param {Array<{
 *   position: number;
 *   state?: string;
 *   enqueuedAt?: string;
 *   pullRequest?: { number: number; labels?: { nodes?: Array<{ name: string }> } };
 *   compounding?: boolean;
 *   securityJump?: boolean;
 * }>} entries
 */
export function normalizeQueueEntries(entries) {
  return (entries ?? []).map(entry => {
    const number = entry.pullRequest?.number;
    if (!Number.isFinite(number)) {
      throw new Error('queue entry is missing pullRequest.number');
    }
    return {
      number,
      position: entry.position,
      state: entry.state,
      enqueuedAt: entry.enqueuedAt,
      compounding:
        entry.compounding ??
        labelNames(entry.pullRequest ?? {}).includes(COMPOUNDING_LABEL),
      securityJump:
        entry.securityJump ?? isSecurityJumpPr(entry.pullRequest ?? {}),
    };
  });
}

/**
 * @param {object} pr
 * @param {boolean} [forceJump]
 * @returns {'capped' | 'exempt'}
 */
export function jumpKind(pr, forceJump = false) {
  return forceJump ||
    isSecurityJumpPr(pr) ||
    isCiPinBumpPr(pr) ||
    isMarketingJumpPr(pr) ||
    hasLabel(pr, REVERT_LABEL)
    ? 'exempt'
    : 'capped';
}

export function jumpEventDescription(prNumber, kind) {
  return `jump #${prNumber} ${kind}`;
}

/**
 * One ledger status, or null. Time is the server's `created_at`; order is the
 * server-assigned status id.
 *
 * @param {{ id?: number; context?: string; description?: string | null; created_at?: string }} status
 */
export function parseJumpEvent(status) {
  if (status?.context !== JUMP_EVENT_CONTEXT) return null;
  const match = /^jump #(\d+) (capped|exempt)$/.exec(
    String(status.description ?? '').trim()
  );
  const atMs = Date.parse(status.created_at ?? '');
  if (!match || !Number.isSafeInteger(status.id) || !Number.isFinite(atMs)) {
    return null;
  }
  return { id: status.id, atMs, pr: Number(match[1]), kind: match[2] };
}

/** Ledger events, deduplicated by id (one status may be read twice), by id. */
function jumpEvents(statuses) {
  const byId = new Map();
  for (const status of statuses ?? []) {
    const event = parseJumpEvent(status);
    if (event) byId.set(event.id, event);
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** Charges in the rolling hour before `nowMs` (the pre-check before a charge). */
export function jumpBudgetFromEvents(statuses, nowMs = Date.now()) {
  const since = nowMs - JUMP_BATCH_S * 1000;
  return {
    count: jumpEvents(statuses).filter(event => event.atMs > since).length,
  };
}

/**
 * Whether the charge with id `ownId` may jump. Depends only on the events
 * before it, so every reader of the same ledger reaches the same answer; a
 * charge that cannot be read back holds no ticket.
 */
export function jumpTicketGranted(statuses, ownId) {
  const events = jumpEvents(statuses);
  const own = events.find(event => event.id === ownId);
  if (!own) return false;
  if (own.kind === 'exempt') return true;
  const since = own.atMs - JUMP_BATCH_S * 1000;
  const before = events.filter(
    event => event.id < own.id && event.atMs > since
  ).length;
  return before < MAX_JUMPED;
}

/**
 * @param {{
 *   pr: object;
 *   queueEntries: Array<{ number: number; position: number; state?: string; enqueuedAt?: string; compounding?: boolean; securityJump?: boolean }>;
 *   jumpBudget?: { count: number };
 *   nowMs?: number;
 *   forceJump?: boolean;
 * }} input
 */
export function compoundingJumpEligible({
  pr,
  queueEntries,
  jumpBudget = { count: 0 },
  nowMs = Date.now(),
  forceJump = false,
}) {
  if (!isCompoundingPr(pr)) {
    return { eligible: false, reason: 'not-compounding' };
  }
  const entries = queueEntries ?? [];
  if (isSecurityJumpPr(pr)) {
    const self = entries.find(entry => entry.number === pr.number);
    if (self?.position === 1) {
      return { eligible: false, reason: 'already-head' };
    }
    if (entries.length === 0) {
      return { eligible: true, reason: 'security-empty-queue' };
    }
    return {
      eligible: true,
      reason: `security-${securitySeverity(pr)}-priority`,
    };
  }
  if (isCiPinBumpPr(pr)) {
    if (entries.length === 0) {
      return { eligible: true, reason: 'ci-pin-empty-queue' };
    }
    const pinSelf = entries.find(entry => entry.number === pr.number);
    if (pinSelf?.position === 1) {
      return { eligible: false, reason: 'already-head' };
    }
    return { eligible: true, reason: 'ci-pin-priority' };
  }
  if (isMarketingJumpPr(pr)) {
    const marketingSelf = entries.find(entry => entry.number === pr.number);
    if (marketingSelf?.position === 1) {
      return { eligible: false, reason: 'already-head' };
    }
    if (
      entries.some(entry => entry.number !== pr.number && entry.securityJump)
    ) {
      return { eligible: false, reason: 'marketing-behind-security-jump' };
    }
    if (entries.length === 0) {
      return { eligible: true, reason: 'marketing-empty-queue' };
    }
    return { eligible: true, reason: 'marketing-priority' };
  }
  if (
    !forceJump &&
    !hasLabel(pr, REVERT_LABEL) &&
    jumpBudget.count >= MAX_JUMPED
  ) {
    return { eligible: false, reason: 'jump-cap-exhausted' };
  }
  const self = entries.find(entry => entry.number === pr.number);
  if (self?.position === 1) {
    return { eligible: false, reason: 'already-head' };
  }
  const head = entries.find(entry => entry.position === 1);
  if (
    head &&
    !head.compounding &&
    Number.isFinite(Date.parse(head.enqueuedAt ?? ''))
  ) {
    const headAgeS = (nowMs - Date.parse(head.enqueuedAt)) / 1000;
    if (headAgeS < ANTI_STARVATION_PRODUCT_HEAD_S && !forceJump) {
      return { eligible: false, reason: 'anti-starvation-product-head' };
    }
  }
  const building = entries.filter(entry =>
    BUILDING_STATES.has(entry.state ?? '')
  );
  if (
    building.some(
      entry =>
        entry.number !== pr.number &&
        Number.isFinite(Date.parse(entry.enqueuedAt ?? '')) &&
        nowMs - Date.parse(entry.enqueuedAt) < 300_000
    ) &&
    !forceJump &&
    !hasLabel(pr, REVERT_LABEL)
  ) {
    return {
      eligible: false,
      reason: 'defer-young-building-groups',
    };
  }
  if (entries.length === 0) {
    return { eligible: true, reason: 'empty-queue' };
  }
  return {
    eligible: true,
    reason: forceJump ? 'forced-compounding-jump' : 'compounding-priority',
  };
}

/** Same shape as {@link import('./main-red-eject.mjs').planJump}. */
export function planCompoundingReenqueue(entries, prNumber) {
  const entry = entries.find(item => item.number === prNumber);
  if (!entry) return { step: 'enqueue-with-jump' };
  if (entry.position === 1) return { step: 'already-head', position: 1 };
  return { step: 'dequeue-then-enqueue-with-jump', staleAt: entry.position };
}

/**
 * An already-queued priority PR moves to the front once. Security keeps its
 * rule below. A marketing-fast-track PR that native auto-merge enqueued at the
 * tail moves to the front once too, but never past a security jump or another
 * marketing jump ahead of it.
 *
 * @param {object} pr
 * @param {Array<{ number: number; position: number; securityJump?: boolean; marketingJump?: boolean }>} entries
 */
export function priorityRejumpWanted(pr, entries) {
  if (isSecurityJumpPr(pr)) return securityRejumpWanted(pr, entries);
  if (!isMarketingJumpPr(pr)) return false;
  const self = (entries ?? []).find(entry => entry.number === pr.number);
  if (!self || self.position === 1) return false;
  return !(entries ?? []).some(
    entry =>
      entry.number !== pr.number &&
      entry.position < self.position &&
      (entry.securityJump || entry.marketingJump)
  );
}

/**
 * An already-queued high or critical security PR moves to the front once: not
 * when it is the head, and not past another security jump (no ping-pong
 * between two security PRs).
 *
 * @param {object} pr
 * @param {Array<{ number: number; position: number; securityJump?: boolean }>} entries
 */
export function securityRejumpWanted(pr, entries) {
  if (!isSecurityJumpPr(pr)) return false;
  const self = (entries ?? []).find(entry => entry.number === pr.number);
  if (!self || self.position === 1) return false;
  return !(entries ?? []).some(
    entry =>
      entry.number !== pr.number &&
      entry.position < self.position &&
      entry.securityJump
  );
}
