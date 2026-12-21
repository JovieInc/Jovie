// TLA-ts model: the Jovie billing lifecycle beyond webhook ordering.
//
// billing-webhook-ordering.tla.ts covers late, reordered and repeated
// subscription webhooks. This model covers what happens around them: refunds
// and disputes, account deletion, a second checkout that slipped past the
// session guard, the user's cancel, and an upgrade over a pending downgrade.
// One customer, subscriptions A (first checkout) and B (a racing second one).
// SCENARIO picks one flow per case so each case stays small.
//
// Mirrored code (apps/web/):
// - lib/stripe/customer-sync/update-status.ts updateUserBillingStatus:
//   subscription_mismatch, stale_event (strict <), retain from another live
//   subscription (JOV-17550), duplicate_event (audit receipt per event id),
//   user_deleted (no grant on a soft-deleted row). `update` below.
// - lib/stripe/webhooks/handlers/charge-handler.ts revokeForCharge and
//   cancelLiveSubscription: the reversed subscription is cancelled; a thrown
//   cancel leaves the event unprocessed and Stripe redelivers it.
// - lib/stripe/webhooks/handlers/checkout-handler.ts with
//   lib/stripe/duplicate-subscription.ts: at checkout completion the earliest
//   live plan subscription is kept and a racing second one is cancelled.
// - app/api/stripe/cancel/route.ts with lib/stripe/subscription-cancel.ts:
//   cancel at period end, for every live subscription of the customer.
// - app/api/account/delete/route.ts: deletion fence, then cancel of every
//   live subscription; the Stripe ids are unlinked only after Stripe confirms.
// - lib/billing/reconciliation/stale-customers.ts and live-subscription-sweep.ts:
//   the daily sweeps.
// - lib/stripe/plan-change.ts executePlanChange: schedules vs immediate change.
//
// The *_FIX constants restore the behaviour before each fix; baseline.json
// keeps one probe case per fix so the model cannot lose the bug it found.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Sub = 'A' | 'B';
type Status = 'none' | 'active' | 'cancelling' | 'canceled';
type Kind = 'checkout' | 'charge' | 'renew' | 'ended';
type Price = 'proY' | 'proM' | 'max';
type Upd =
  | 'applied'
  | 'duplicate'
  | 'mismatch'
  | 'stale'
  | 'retained'
  | 'deleted';

const SCENARIO = 'refund' as string;
const MAX_EVENTS = 4 as number;
// Bug 1: a retried refund/dispute (duplicate_event) or a stale one still
// cancels the reversed subscription.
const REVERSAL_CANCEL_FIX = true as boolean;
// Bug 2: deletion cancels live subscriptions (keeps the customer id for the
// stale-customer sweep when Stripe is down), and the sweep retries.
const DELETE_CANCEL_FIX = true as boolean;
// Bug 2: billing writes never grant a plan to a soft-deleted user.
const DELETED_GUARD_FIX = true as boolean;
// Bug 3: checkout completion cancels a second live subscription.
const DUPLICATE_GUARD_FIX = true as boolean;
// Bug 3: the user's cancel ends every live subscription of the customer.
const CANCEL_ALL_FIX = true as boolean;
// Bug 4: an immediate upgrade releases a pending downgrade schedule.
const RELEASE_SCHEDULE_FIX = true as boolean;

let started = false;
let stripeA: Status = 'none';
let stripeB: Status = 'none';
let firstCreated: Sub | null = null;
let emitted = 0;
let failsLeft = 1;
let pending: Array<[Kind, Sub, number]> = [];
let appliedIds: number[] = [];

let isPro = false;
let subId: Sub | null = null;
let last: number | null = null;
let linked = false;
let deleted = false;
let grantedAfterDelete = false;
let reversed: Sub | null = null;
let cancelRequested = false;
let sweptAfterDelete = false;

let price: Price = 'proY';
let scheduled: Price | null = null;
let intent: Price = 'proY';
let phaseEnded = false;

const statusOf = (s: Sub): Status => (s === 'A' ? stripeA : stripeB);
const setStatus = (s: Sub, v: Status) => {
  if (s === 'A') stripeA = v;
  else stripeB = v;
};
const isLive = (s: Sub) =>
  statusOf(s) === 'active' || statusOf(s) === 'cancelling';
const other = (s: Sub): Sub => (s === 'A' ? 'B' : 'A');
const liveCount = () => (isLive('A') ? 1 : 0) + (isLive('B') ? 1 : 0);
const anyLive = () => liveCount() > 0;
const emit = (k: Kind, s: Sub) => {
  emitted += 1;
  pending = [...pending, [k, s, emitted]];
};
// MAX_EVENTS bounds what Stripe starts (payments, reversals, renewals); the
// subscription.deleted event of a cancel is always emitted (each sub ends once).
const canEmit = () => emitted < MAX_EVENTS;

export const init_ = () => {
  if (started) return;
  started = true;
  if (SCENARIO === 'refund' || SCENARIO === 'delete') {
    stripeA = 'active';
    firstCreated = 'A';
    isPro = true;
    subId = 'A';
    linked = true;
  }
};

const write = (
  pro: boolean,
  s: Sub | null,
  ts: number | null,
  id: number | null
) => {
  if (pro && deleted) grantedAfterDelete = true;
  isPro = pro;
  subId = s;
  if (ts !== null) last = ts;
  if (id !== null) appliedIds = [...appliedIds, id];
};

// updateUserBillingStatus. For a grant `s` is the subscription written; for a
// downgrade it is expectedSubscriptionId.
const update = (pro: boolean, s: Sub, id: number): Upd => {
  if (DELETED_GUARD_FIX && deleted && pro) return 'deleted';
  if (!pro && subId !== null && subId !== s) return 'mismatch';
  if (last !== null && id < last) return 'stale';
  if (!pro && linked && isLive(other(s))) {
    // The retained grant goes through the same writer, so it is guarded too.
    if (!(DELETED_GUARD_FIX && deleted)) write(true, other(s), id, null);
    return 'retained';
  }
  if (appliedIds.includes(id)) return 'duplicate';
  write(pro, pro ? s : null, id, id);
  return 'applied';
};

// stripe.subscriptions.cancel; false when the call throws.
const cancelNow = (s: Sub, fails: boolean): boolean => {
  if (!isLive(s)) return true;
  if (fails && failsLeft > 0) {
    failsLeft -= 1;
    return false;
  }
  setStatus(s, 'canceled');
  emit('ended', s);
  return true;
};

// Stripe side.
export const pay = (s: Sub) => {
  if (!started || !canEmit() || statusOf(s) !== 'none') return;
  if (SCENARIO !== 'duplicate' && s === 'B') return;
  if (SCENARIO !== 'duplicate' || deleted) return;
  // Both sessions were created before either completed (check-then-act).
  // Paying a checkout is a new purchase decision, so an earlier cancel no
  // longer speaks for it.
  cancelRequested = false;
  setStatus(s, 'active');
  if (firstCreated === null) firstCreated = s;
  linked = true;
  emit('checkout', s);
};
export const reverseCharge = () => {
  if (SCENARIO !== 'refund' || reversed !== null || !canEmit()) return;
  if (!isLive('A')) return;
  reversed = 'A';
  emit('charge', 'A');
};
// Renewals matter for reversals and deletion; the duplicate flow leaves them
// to billing-webhook-ordering.tla.ts to keep its state space small.
export const renew = (s: Sub) => {
  if (SCENARIO === 'duplicate' || SCENARIO === 'plan') return;
  if (!canEmit() || statusOf(s) !== 'active') return;
  emit('renew', s);
};
export const periodEnd = (s: Sub) => {
  if (statusOf(s) !== 'cancelling') return;
  setStatus(s, 'canceled');
  emit('ended', s);
};

const keeper = (): Sub | null => {
  if (firstCreated !== null && isLive(firstCreated)) return firstCreated;
  const second = firstCreated === null ? null : other(firstCreated);
  return second !== null && isLive(second) ? second : null;
};

// Deliver pending event i. `cancelFails`: a Stripe cancel in the handler
// throws (once per run), so the event stays queued and Stripe redelivers it.
export const deliver = (i: 0 | 1 | 2 | 3, cancelFails: boolean) => {
  if (i >= pending.length) return;
  const [kind, s, id] = pending[i];
  const consume = () => {
    pending = pending.filter((_, j) => j !== i);
  };
  if (kind === 'checkout') {
    if (DUPLICATE_GUARD_FIX && isLive(s) && isLive(other(s))) {
      if (keeper() !== s) {
        if (!cancelNow(s, cancelFails)) return;
        consume();
        return;
      }
    }
    update(isLive(s), s, id);
    consume();
    return;
  }
  if (kind === 'renew') {
    update(true, s, id);
    consume();
    return;
  }
  if (kind === 'ended') {
    update(false, s, id);
    consume();
    return;
  }
  // charge.refunded / charge.dispute.created: revokeForCharge.
  const r = update(false, s, id);
  const cancel = REVERSAL_CANCEL_FIX
    ? true
    : r === 'applied' || r === 'retained' || r === 'mismatch';
  if (cancel && !cancelNow(s, cancelFails)) return;
  consume();
};

// POST /api/stripe/cancel: needs isPro and a stored subscription id.
export const cancelRequest = () => {
  if (SCENARIO !== 'duplicate' || deleted || !isPro || subId === null) return;
  cancelRequested = true;
  const ends: Sub[] = CANCEL_ALL_FIX ? ['A', 'B'] : [subId];
  for (const s of ends) {
    if (statusOf(s) === 'active') setStatus(s, 'cancelling');
  }
};

// Cancel every live subscription of the customer (account deletion and the
// stale-customer sweep); false when Stripe is down.
const cancelAllNow = (fails: boolean): boolean => {
  if (!anyLive()) return true;
  if (fails && failsLeft > 0) {
    failsLeft -= 1;
    return false;
  }
  for (const s of ['A', 'B'] as Sub[]) {
    if (isLive(s)) {
      setStatus(s, 'canceled');
      emit('ended', s);
    }
  }
  return true;
};

// POST /api/account/delete.
export const deleteAccount = (stripeDown: boolean) => {
  if (SCENARIO !== 'delete' || deleted || !started) return;
  if (DELETE_CANCEL_FIX) {
    const cancelled = cancelAllNow(stripeDown);
    deleted = true;
    // The customer id stays when Stripe is down, so the sweep can retry.
    if (cancelled) {
      linked = false;
      subId = null;
    }
    return;
  }
  deleted = true;
  linked = false;
  subId = null;
};

// Daily reconciliation: the customer-level pass and live sweep reach a user
// only through its stored customer id; the stale-customer sweep retries the
// cancel for a deleted user who still holds one.
export const reconcile = (stripeDown: boolean) => {
  if (!started) return;
  if (deleted && linked && DELETE_CANCEL_FIX) {
    if (cancelAllNow(stripeDown)) {
      linked = false;
      subId = null;
      sweptAfterDelete = true;
    }
    return;
  }
  if (deleted && !linked) sweptAfterDelete = true;
  if (!linked) return;
  const live = keeper();
  if (live !== null) {
    if (DELETED_GUARD_FIX && deleted) return;
    if (!isPro || subId !== live) write(true, live, null, null);
  } else if (isPro || subId !== null) write(false, null, null, null);
};

// lib/stripe/plan-change.ts: proY -> proM is an interval downgrade (scheduled
// for period end); any pro price -> max is an immediate upgrade.
export const scheduleDowngrade = () => {
  if (SCENARIO !== 'plan' || phaseEnded || price !== 'proY') return;
  scheduled = 'proM';
  intent = 'proM';
};
export const upgradeNow = () => {
  if (SCENARIO !== 'plan' || phaseEnded || price === 'max') return;
  if (RELEASE_SCHEDULE_FIX) scheduled = null;
  price = 'max';
  intent = 'max';
};
export const phaseEnd = () => {
  if (SCENARIO !== 'plan' || phaseEnded) return;
  if (scheduled !== null) price = scheduled;
  scheduled = null;
  phaseEnded = true;
};

const settled = () => pending.length === 0;

// After a full refund or dispute, once Stripe's retries are done the reversed
// subscription is cancelled, so no renewal or reconciliation can restore Pro.
export const reversedSubscriptionEnds = () =>
  !settled() || reversed === null || !isLive(reversed);
export const noProFromReversedSubscription = () =>
  !settled() || reversed === null || !isPro || subId !== reversed;

// A deleted account is never granted a plan again, and while it still has a
// live subscription it keeps the customer id the stale-customer sweep needs.
export const deletedUserNeverRegranted = () => !grantedAfterDelete;
export const deletedUserBillingRecoverable = () =>
  !deleted || !anyLive() || linked;
export const deletedUserNotBilledAfterSweep = () =>
  !sweptAfterDelete || !anyLive();

// A customer ends with at most one live subscription, and the user's cancel
// leaves nothing that renews.
export const atMostOneLiveSubscription = () => !settled() || liveCount() <= 1;
export const cancelStopsAllBilling = () =>
  !settled() ||
  !cancelRequested ||
  (stripeA !== 'active' && stripeB !== 'active');

// The plan in force after the period boundary is the one the user chose last.
export const planMatchesLastChoice = () => !phaseEnded || price === intent;
