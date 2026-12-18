// TLA-ts model: Stripe subscription webhooks -> the users billing row.
//
// One customer, two subscriptions A and B. Stripe events arrive late, out of
// order and more than once. The app applies each event's snapshot through
// updateUserBillingStatus (apps/web/lib/stripe/customer-sync/update-status.ts):
// dedup by event id, stale check on second-resolution timestamps, and the
// subscription_mismatch guard. Daily reconciliation runs once webhooks settle.
//
// RETAIN_FROM_LIVE mirrors JOV-17550: a keyed downgrade keeps access from the
// customer's other live subscription, the retained grant carries no event id,
// and reconciliation works at customer level. With it off, the model shows the
// lockout the fix closes; scripts/formal/run-models.mjs keeps that case as a
// probe so the model cannot silently lose the ability to find the bug.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Sub = 'A' | 'B';
type Status = 'none' | 'active' | 'ended';

const MAX_EVENTS = 3;
// A second checkout can complete before the guard sees the first.
const ALLOW_CONCURRENT = true;
// true: every event gets its own second. false: events can share a second.
const STRICT_TS = true;
const RETAIN_FROM_LIVE = true;

let stripeA: Status = 'none';
let stripeB: Status = 'none';
let clock = 1;
let emitted = 0;
let pending: Array<[Sub, boolean, number, number]> = [];
let appliedIds: number[] = [];

let isPro = false;
let subId: Sub | null = null;
let last: number | null = null;
let reconciledQuiet = false;

const statusOf = (s: Sub): Status => (s === 'A' ? stripeA : stripeB);
const setStatus = (s: Sub, v: Status) => {
  if (s === 'A') stripeA = v;
  else stripeB = v;
};
const anyActive = () => stripeA === 'active' || stripeB === 'active';
const emit = (s: Sub, active: boolean) => {
  reconciledQuiet = false;
  emitted += 1;
  pending = [...pending, [s, active, clock, emitted]];
};
const advance = (tick: boolean) => {
  if (tick || STRICT_TS) clock += 1;
};

export const stripeStart = (s: Sub, tick: boolean) => {
  if (emitted >= MAX_EVENTS || statusOf(s) !== 'none') return;
  if (!ALLOW_CONCURRENT && anyActive()) return;
  advance(tick);
  setStatus(s, 'active');
  emit(s, true);
};
export const stripeRenew = (s: Sub, tick: boolean) => {
  if (emitted >= MAX_EVENTS || statusOf(s) !== 'active') return;
  advance(tick);
  emit(s, true);
};
export const stripeEnd = (s: Sub, tick: boolean) => {
  if (emitted >= MAX_EVENTS || statusOf(s) !== 'active') return;
  advance(tick);
  setStatus(s, 'ended');
  emit(s, false);
};

const write = (
  pro: boolean,
  s: Sub | null,
  ts: number | null,
  id: number | null
) => {
  reconciledQuiet = false;
  isPro = pro;
  subId = s;
  if (ts !== null) last = ts;
  if (id !== null) appliedIds = [...appliedIds, id];
};

const otherLive = (s: Sub): Sub | null => {
  const other: Sub = s === 'A' ? 'B' : 'A';
  return statusOf(other) === 'active' ? other : null;
};

// Deliver pending event i; keep=true leaves it queued (Stripe redelivers).
export const deliver = (i: 0 | 1 | 2, keep: boolean) => {
  if (i >= pending.length) return;
  const [s, active, ts, id] = pending[i];
  if (!keep) pending = pending.filter((_, j) => j !== i);
  if (appliedIds.includes(id)) return;
  if (active) {
    if (last !== null && ts < last) return;
    write(true, s, ts, id);
    return;
  }
  if (subId !== null && subId !== s) return;
  if (last !== null && ts < last) return;
  const retained = RETAIN_FROM_LIVE ? otherLive(s) : null;
  // The retained grant is keyed by the live subscription, not by this event.
  if (retained !== null) write(true, retained, ts, null);
  else write(false, null, ts, id);
};

// Daily reconciliation once webhooks have settled.
export const reconcile = () => {
  if (pending.length > 0 || reconciledQuiet) return;
  if (RETAIN_FROM_LIVE) {
    const live: Sub | null =
      subId !== null && statusOf(subId) === 'active'
        ? subId
        : stripeA === 'active'
          ? 'A'
          : stripeB === 'active'
            ? 'B'
            : null;
    if (live !== null) {
      if (!isPro || subId !== live) write(true, live, null, null);
    } else if (isPro || subId !== null) write(false, null, null, null);
  } else if (subId !== null) {
    // Before JOV-17550: only users with a subscription id were checked.
    if (statusOf(subId) === 'active') {
      if (!isPro) write(true, subId, null, null);
    } else write(false, null, null, null);
  }
  reconciledQuiet = true;
};

// Once every webhook is processed, nobody with a live subscription is Free.
export const noPaidLockout = () => pending.length > 0 || !anyActive() || isPro;
// Once settled and reconciled, access matches Stripe.
export const convergedAfterReconcile = () =>
  !reconciledQuiet || isPro === anyActive();
