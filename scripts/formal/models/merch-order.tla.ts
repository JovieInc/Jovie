// TLA-ts model: a merch order's money and fulfillment when Stripe events,
// refunds and fulfillment workers race.
//
// Mirrors (apps/web/):
// - lib/merch/orders.ts handleMerchCheckoutCompleted: read the order, write the
//   payout ledger row, mark the order paid (with payment intent and shipping
//   address), then queue the fulfillment job.
// - lib/merch/orders.ts handleMerchChargeRefunded: find the order (by payment
//   intent, else by the merch_order_id Stripe copies from the PaymentIntent onto
//   the charge), mark it refunded, reverse the ledger.
// - lib/merch/orders.ts processMerchFulfillmentJobs + fulfillMerchOrder: claim a
//   job, create the Printful draft, record it, confirm it, record submission.
// - app/api/webhooks/stripe-merch/route.ts leases per event id, so a refund and
//   a checkout completion for the same order run concurrently. A non-2xx (a
//   crash mid-handler) makes Stripe redeliver the event.
//
// The customer has paid at Stripe from the start; Stripe may fully refund once,
// at any moment. Handlers and workers crash between statements (bounded). A
// crashed worker leaves its job 'running'; a stalled one can outlive its lease.
//
// Constants restore pre-fix behaviour for the probe cases in baseline.json:
// - GUARDED_ORDER_WRITES=false: fulfillment, the paid write and the worker's
//   failure path wrote the order filtered on id only, so they overwrote a refund.
// - REFUND_LOOKUP_BY_METADATA=false: a refund handled before the completion was
//   looked up by payment intent only, found nothing and was acknowledged.
// - RECLAIM_STALE_JOBS=false: a job left 'running' by a crashed worker was never
//   claimed again.
// - JOB_AFTER_PAID=false: the job row was inserted before the order was paid.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type OrderStatus =
  | 'created'
  | 'paid'
  | 'hold'
  | 'draft'
  | 'submitted'
  | 'refunded';
type JobStatus =
  | 'none'
  | 'queued'
  | 'running'
  | 'failed'
  | 'succeeded'
  | 'blocked';
type Ledger = 'none' | 'live' | 'reversed';
// Completion handler steps: idle -> read -> (ledger, paid, recheck, job) -> idle.
type CPc = 'idle' | 'ledger' | 'paid' | 'recheck' | 'job' | 'jobFirst';
type RPc = 'idle' | 'found' | 'reverse';
type WPc =
  | 'idle'
  | 'claimed'
  | 'drafting'
  | 'drafted'
  | 'draftWritten'
  | 'guarded'
  | 'confirmed';
type W = 0 | 1;

const GUARDED_ORDER_WRITES = true;
const REFUND_LOOKUP_BY_METADATA = true;
const RECLAIM_STALE_JOBS = true;
const JOB_AFTER_PAID = true;
const MAX_CRASHES = 1;
const MAX_RUNS = 2;
const MAX_ATTEMPTS = 2;

// Stripe
let refundIssued = false;
let completedPending = true;
let refundPending = false;
// merch_orders row
let status: OrderStatus = 'created';
let paymentRecorded = false; // stripe_payment_intent_id + shipping address written
let draftIdRecorded = false; // printful_order_id written
let flagged = false; // refunded order with a possibly confirmed Printful order: error + alert
// merch_payout_ledger_entries row
let ledger: Ledger = 'none';
// merch_fulfillment_jobs row
let job: JobStatus = 'none';
let jobToken = 0;
let leaseExpired = false;
let attempts = 0;
// Printful
let confirmed = false;
// History
let confirmedAfterRefund = false;
let refundOverwritten = false;
// Processes
let cpc: CPc = 'idle';
let rpc: RPc = 'idle';
let wpc0: WPc = 'idle';
let wpc1: WPc = 'idle';
let wtoken0 = 0;
let wtoken1 = 0;
let crashes = 0;
let runs = 0;

const setStatus = (next: OrderStatus) => {
  if (status === 'refunded' && next !== 'refunded') refundOverwritten = true;
  status = next;
};
const pcOf = (w: W): WPc => (w === 0 ? wpc0 : wpc1);
const tokenOf = (w: W) => (w === 0 ? wtoken0 : wtoken1);
const setW = (w: W, pc: WPc) => {
  if (w === 0) wpc0 = pc;
  else wpc1 = pc;
};
const preSubmit = (s: OrderStatus) =>
  s === 'created' || s === 'paid' || s === 'hold';
const fenced = (w: W) =>
  !GUARDED_ORDER_WRITES ||
  !RECLAIM_STALE_JOBS ||
  (job === 'running' && jobToken === tokenOf(w));

// ---- Stripe ----
export const stripeRefund = () => {
  if (refundIssued) return;
  refundIssued = true;
  refundPending = true;
};

// ---- checkout.session.completed ----
export const completedStart = () => {
  if (!completedPending || cpc !== 'idle') return;
  if (status !== 'created' && status !== 'paid') {
    // A redelivery after a crash may find its own ledger row live on an order
    // refunded meanwhile: reverse it before acknowledging.
    if (GUARDED_ORDER_WRITES && status === 'refunded' && ledger === 'live') {
      ledger = 'reversed';
    }
    completedPending = false; // acknowledged, nothing to do
    return;
  }
  cpc = JOB_AFTER_PAID ? 'ledger' : 'jobFirst';
};
export const completedStep = () => {
  if (cpc === 'idle') return;
  if (cpc === 'jobFirst') {
    if (job === 'none') job = 'queued';
    cpc = 'ledger';
    return;
  }
  if (cpc === 'ledger') {
    if (ledger === 'none') ledger = 'live';
    cpc = 'paid';
    return;
  }
  if (cpc === 'paid') {
    if (!GUARDED_ORDER_WRITES || status === 'created' || status === 'paid') {
      setStatus('paid');
      paymentRecorded = true;
      cpc = JOB_AFTER_PAID ? 'job' : 'idle';
      if (!JOB_AFTER_PAID) completedPending = false;
      return;
    }
    cpc = 'recheck';
    return;
  }
  if (cpc === 'recheck') {
    // The paid write lost to a refund: take back the ledger row this handler wrote.
    if (status === 'refunded' && ledger === 'live') ledger = 'reversed';
    cpc = 'idle';
    completedPending = false;
    return;
  }
  if (cpc === 'job') {
    if (job === 'none') job = 'queued';
    cpc = 'idle';
    completedPending = false;
  }
};
export const completedCrash = () => {
  if (cpc === 'idle' || crashes >= MAX_CRASHES) return;
  crashes += 1;
  cpc = 'idle'; // non-2xx: Stripe redelivers
};

// ---- charge.refunded ----
export const refundStart = () => {
  if (!refundPending || rpc !== 'idle') return;
  const found = paymentRecorded || REFUND_LOOKUP_BY_METADATA;
  if (!found) {
    refundPending = false; // acknowledged and dropped
    return;
  }
  rpc = 'found';
};
export const refundStep = () => {
  if (rpc === 'found') {
    setStatus('refunded');
    // A recorded Printful order may already be confirmed: alert to cancel it.
    if (GUARDED_ORDER_WRITES && draftIdRecorded) flagged = true;
    rpc = 'reverse';
    return;
  }
  if (rpc === 'reverse') {
    if (ledger === 'live') ledger = 'reversed';
    rpc = 'idle';
    refundPending = false;
  }
};
export const refundCrash = () => {
  if (rpc === 'idle' || crashes >= MAX_CRASHES) return;
  crashes += 1;
  rpc = 'idle';
};

// ---- fulfillment worker ----
const claimable = () =>
  job === 'queued' ||
  job === 'failed' ||
  (RECLAIM_STALE_JOBS && job === 'running' && leaseExpired);

export const leaseExpire = () => {
  if (job === 'running') leaseExpired = true;
};

const finishJob = (w: W, next: JobStatus) => {
  if (fenced(w)) job = next;
  setW(w, 'idle');
};

// catch block of processMerchFulfillmentJobs
const fail = (w: W) => {
  // The job write's result says whether this run still owns the job.
  const owned = fenced(w);
  if (owned) {
    attempts += 1;
    job = attempts >= MAX_ATTEMPTS ? 'blocked' : 'failed';
  }
  // Fixed: only a run that still owns the job, and only orders not yet at Printful.
  const canWrite = GUARDED_ORDER_WRITES
    ? owned && preSubmit(status)
    : status !== 'draft';
  if (canWrite) setStatus('hold');
  setW(w, 'idle');
};

export const claim = (w: W) => {
  if (pcOf(w) !== 'idle' || runs >= MAX_RUNS || !claimable()) return;
  runs += 1;
  jobToken += 1;
  if (w === 0) wtoken0 = jobToken;
  else wtoken1 = jobToken;
  job = 'running';
  leaseExpired = false;
  setW(w, 'claimed');
};

export const workerStep = (w: W) => {
  const pc = pcOf(w);
  if (pc === 'idle') return;
  if (pc === 'claimed') {
    if (status === 'refunded') {
      if (GUARDED_ORDER_WRITES) {
        // Terminal: never retried. A recorded Printful draft may have been confirmed.
        if (draftIdRecorded) flagged = true;
        finishJob(w, 'blocked');
      } else fail(w);
      return;
    }
    if (status === 'submitted') {
      if (GUARDED_ORDER_WRITES) finishJob(w, 'succeeded');
      else fail(w);
      return;
    }
    if (status === 'draft') {
      setW(w, 'draftWritten'); // resume the recorded draft
      return;
    }
    if ((status === 'paid' || status === 'hold') && paymentRecorded) {
      setW(w, 'drafting');
      return;
    }
    fail(w); // not ready (checkout_created) or no shipping address
    return;
  }
  if (pc === 'drafting') {
    setW(w, 'drafted'); // createDraftOrder at Printful (unconfirmed drafts never ship)
    return;
  }
  if (pc === 'drafted') {
    if (!GUARDED_ORDER_WRITES || status === 'paid' || status === 'hold') {
      setStatus('draft');
      draftIdRecorded = true;
      setW(w, 'draftWritten');
      return;
    }
    fail(w);
    return;
  }
  if (pc === 'draftWritten') {
    // Re-check the order right before confirming.
    if (!GUARDED_ORDER_WRITES || status === 'draft') {
      setW(w, 'guarded');
      return;
    }
    if (status === 'refunded' && draftIdRecorded) flagged = true;
    fail(w);
    return;
  }
  if (pc === 'guarded') {
    // First confirmation of an order already refunded (a repeat confirm of a
    // submitted order changes nothing at Printful).
    if (status === 'refunded' && !confirmed) confirmedAfterRefund = true;
    confirmed = true; // confirmOrder at Printful
    setW(w, 'confirmed');
    return;
  }
  if (pc === 'confirmed') {
    if (!GUARDED_ORDER_WRITES || status === 'draft') setStatus('submitted');
    else if (status === 'refunded') flagged = true;
    finishJob(w, 'succeeded');
  }
};

export const workerCrash = (w: W) => {
  if (pcOf(w) === 'idle' || crashes >= MAX_CRASHES) return;
  crashes += 1;
  setW(w, 'idle'); // job stays 'running'
};

// Nothing left to happen: every event acknowledged, every process idle, and no
// job a worker can still pick up (a 'running' job is picked up after its lease
// when reclaim is on).
const quiescent = () =>
  !completedPending &&
  !refundPending &&
  cpc === 'idle' &&
  rpc === 'idle' &&
  wpc0 === 'idle' &&
  wpc1 === 'idle' &&
  !(
    job === 'queued' ||
    job === 'failed' ||
    (RECLAIM_STALE_JOBS && job === 'running')
  );

// A recorded refund is never overwritten by a later write.
export const refundIsFinal = () => !refundOverwritten;
// A refunded order is never submitted to Printful without an alert to cancel it
// (the only window is a refund landing during the confirm call itself).
export const refundedOrderNeverSubmittedSilently = () =>
  !quiescent() || !confirmedAfterRefund || flagged;
// Every full refund ends with the order refunded and the ledger reversed,
// whatever order the events arrive in.
export const fullRefundAlwaysRecorded = () =>
  !quiescent() || !refundIssued || (status === 'refunded' && ledger !== 'live');
// A paid, unrefunded order has its payment and a live ledger row recorded.
export const paidOrderHasLedgerAndPayment = () =>
  !quiescent() || refundIssued || (paymentRecorded && ledger === 'live');
// A paid, unrefunded order is eventually submitted or explicitly held (job blocked).
export const noStrandedPaidOrder = () =>
  !quiescent() || refundIssued || status === 'submitted' || job === 'blocked';
