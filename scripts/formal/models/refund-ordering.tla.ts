// TLA-ts model: payment ledgers where a refund can race or precede the event
// that records the payment. FLOW picks the scenario.
//
// FLOW = 'tips' mirrors apps/web/app/api/webhooks/stripe-tips/route.ts:
// - handleCheckoutCompleted inserts the tip as 'completed' with
//   onConflictDoNothing on payment_intent_id (redeliveries are no-ops).
// - handleChargeRefunded applies a charge.refunded snapshot (cumulative
//   amount_refunded). A full refund marks the tip refunded; when no tip row
//   exists yet it inserts a 'refunded' row from the charge's metadata (Stripe
//   copies the PaymentIntent metadata onto the charge), which the later
//   completion insert then leaves alone. A partial refund is recorded in the
//   tip's metadata and does not change its status.
// The route has no event lease: deliveries of the same or different events run
// concurrently, arrive in any order, and are redelivered.
//
// FLOW = 'referral' mirrors apps/web/lib/referrals/service.ts:
// - activateReferral (subscription activation): select the pending referral,
//   then update it to active only while it is still pending.
// - recordCommission (invoice.paid): find the active referral, insert a pending
//   commission, then cancel it if the invoice's refund was already recorded
//   (also when the commission already existed, e.g. on a redelivery).
// - reverseReferralCommission (charge.refunded, full refunds only): record the
//   reversal in referral_commission_reversals, then cancel the commission.
// - expireReferralOnChurn (subscription deleted / refund revoke): churn the
//   active or pending referral.
//
// Constants restore pre-fix behaviour for probe cases in baseline.json:
// - DURABLE_REFUND=false: a refund that finds no tip / commission is dropped.
// - PARTIAL_AWARE=false: any charge.refunded marks the tip refunded.
// - GUARDED_ACTIVATION=false: activateReferral updates by id only.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Flow = 'tips' | 'referral';
type TipStatus = 'none' | 'completed' | 'refunded';
type RefStatus = 'pending' | 'active' | 'churned';
type Commission = 'none' | 'pending' | 'cancelled';

const FLOW = 'tips' as Flow;
const DURABLE_REFUND = true;
const PARTIAL_AWARE = true;
const GUARDED_ACTIVATION = true;
const MAX_DELIVERIES = 5;

let deliveries = 0;

// ---------------- tips ----------------
// Stripe: total 2 units. refundedUnits is cumulative at Stripe.
let refundedUnits = 0;
// Pending charge.refunded snapshots (amount_refunded at emission), any order.
let refundEvents: number[] = [];
let completedDeliveries = 0;
let tip: TipStatus = 'none';
let tipRefundedUnits = 0; // metadata.refund.amountRefundedCents
// In-flight full-refund handler: 0 idle, 1 after a missed update, 2 after a lost insert.
let tipRefundPc = 0;

export const stripePartialRefund = () => {
  if (FLOW !== 'tips' || refundedUnits !== 0) return;
  refundedUnits = 1;
  refundEvents = [...refundEvents, 1];
};
export const stripeFullRefund = () => {
  if (FLOW !== 'tips' || refundedUnits === 2) return;
  refundedUnits = 2;
  refundEvents = [...refundEvents, 2];
};

// checkout.session.completed, delivered up to twice (Stripe redelivers).
export const tipCompleted = () => {
  if (
    FLOW !== 'tips' ||
    completedDeliveries >= 2 ||
    deliveries >= MAX_DELIVERIES
  )
    return;
  completedDeliveries += 1;
  deliveries += 1;
  if (tip === 'none') tip = 'completed'; // insert ... onConflictDoNothing(payment_intent_id)
};

// Deliver charge.refunded snapshot i; keep=true leaves it queued (redelivery).
export const tipRefundDeliver = (i: 0 | 1, keep: boolean) => {
  if (FLOW !== 'tips' || tipRefundPc !== 0 || i >= refundEvents.length) return;
  if (deliveries >= MAX_DELIVERIES) return;
  deliveries += 1;
  const amount = refundEvents[i];
  if (!keep) refundEvents = refundEvents.filter((_, j) => j !== i);
  const full = amount === 2;
  if (PARTIAL_AWARE && !full) {
    // metadata only, and never on a tip already refunded
    if (tip === 'completed' && amount > tipRefundedUnits)
      tipRefundedUnits = amount;
    return;
  }
  if (tip !== 'none') {
    tip = 'refunded';
    return;
  }
  if (DURABLE_REFUND) tipRefundPc = 1; // update missed: insert next
};
// Full-refund handler, second and third statements.
export const tipRefundStep = () => {
  if (FLOW !== 'tips' || tipRefundPc === 0) return;
  if (tipRefundPc === 1) {
    if (tip === 'none') {
      tip = 'refunded'; // insert 'refunded' row
      tipRefundPc = 0;
      return;
    }
    tipRefundPc = 2; // conflict: the completion inserted meanwhile
    return;
  }
  tip = 'refunded'; // update again
  tipRefundPc = 0;
};

// ---------------- referrals ----------------
let referral: RefStatus = 'pending';
let commission: Commission = 'none';
let reversalRecorded = false;
let invoiceRefunded = false; // full refund issued at Stripe
let refundPending = false;
let invoicePaidPending = true;
let activationPending = true;
let churnPending = false;
let churnResurrected = false;
// activateReferral: 0 idle, 1 after selecting the pending referral
let activatePc = 0;
// recordCommission: 0 idle, 1 after finding the active referral, 2 after insert
let recordPc = 0;
// reverseReferralCommission: 0 idle, 1 after recording the reversal
let reversePc = 0;

const setReferral = (next: RefStatus) => {
  if (referral === 'churned' && next !== 'churned') churnResurrected = true;
  referral = next;
};

export const stripeInvoiceRefund = () => {
  if (FLOW !== 'referral' || invoiceRefunded) return;
  invoiceRefunded = true;
  refundPending = true;
};
export const subscriptionDeleted = () => {
  if (FLOW !== 'referral' || churnPending || referral === 'churned') return;
  churnPending = true;
};

export const activateStart = () => {
  if (FLOW !== 'referral' || !activationPending || activatePc !== 0) return;
  if (referral !== 'pending') {
    activationPending = false;
    return;
  }
  activatePc = 1;
};
export const activateWrite = () => {
  if (FLOW !== 'referral' || activatePc !== 1) return;
  if (!GUARDED_ACTIVATION || referral === 'pending') setReferral('active');
  activatePc = 0;
  activationPending = false;
};

export const recordStart = () => {
  if (FLOW !== 'referral' || !invoicePaidPending || recordPc !== 0) return;
  if (commission !== 'none') {
    // Already recorded (e.g. a redelivery after a crash): still honour a
    // recorded reversal.
    if (DURABLE_REFUND && reversalRecorded && commission === 'pending') {
      commission = 'cancelled';
    }
    invoicePaidPending = false;
    return;
  }
  if (referral !== 'active') {
    invoicePaidPending = false; // no active referral
    return;
  }
  recordPc = 1;
};
export const recordStep = () => {
  if (FLOW !== 'referral' || recordPc === 0) return;
  if (recordPc === 1) {
    if (commission === 'none') commission = 'pending'; // onConflictDoNothing
    if (!DURABLE_REFUND) {
      recordPc = 0;
      invoicePaidPending = false;
      return;
    }
    recordPc = 2;
    return;
  }
  if (reversalRecorded && commission === 'pending') commission = 'cancelled';
  recordPc = 0;
  invoicePaidPending = false;
};
export const recordCrash = () => {
  if (FLOW !== 'referral' || recordPc === 0 || deliveries >= MAX_DELIVERIES)
    return;
  deliveries += 1;
  recordPc = 0; // non-2xx: Stripe redelivers invoice.paid
};

export const reverseStart = () => {
  if (FLOW !== 'referral' || !refundPending || reversePc !== 0) return;
  if (DURABLE_REFUND) reversalRecorded = true;
  reversePc = 1;
};
export const reverseStep = () => {
  if (FLOW !== 'referral' || reversePc !== 1) return;
  if (commission === 'pending') commission = 'cancelled';
  reversePc = 0;
  refundPending = false;
};

export const churn = () => {
  if (FLOW !== 'referral' || !churnPending) return;
  if (referral === 'active' || referral === 'pending') setReferral('churned');
  churnPending = false;
};

const tipsQuiet = () =>
  refundEvents.length === 0 && tipRefundPc === 0 && completedDeliveries >= 1;
const referralQuiet = () =>
  !refundPending &&
  !invoicePaidPending &&
  !activationPending &&
  !churnPending &&
  activatePc === 0 &&
  recordPc === 0 &&
  reversePc === 0;

// A fully refunded tip never ends up shown as completed.
export const refundedTipNeverShownCompleted = () =>
  FLOW !== 'tips' || !tipsQuiet() || refundedUnits !== 2 || tip === 'refunded';
// A partial refund is never recorded as a full one.
export const partialRefundNotRecordedAsFull = () =>
  FLOW !== 'tips' || tip !== 'refunded' || refundedUnits === 2;
// No payable (pending) commission survives for a refunded invoice.
export const noPayableCommissionForRefundedInvoice = () =>
  FLOW !== 'referral' ||
  !referralQuiet() ||
  !invoiceRefunded ||
  commission !== 'pending';
// A churned referral stays churned.
export const churnedReferralStaysChurned = () =>
  FLOW !== 'referral' || !churnResurrected;
