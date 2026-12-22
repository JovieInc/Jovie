// TLA-ts model: the founder approval inbox (one Summer card, JOV-16598).
//
// Mirrors apps/web/lib/approvals/queue.ts (recordAction, recordSourceAction,
// claim, the refill's produceAll), apps/web/lib/approvals/queue-store.server.ts
// (close and claim, each one conditional UPDATE), apps/web/lib/approvals/
// decide.server.ts (decideApproval for Summer cards: claim, decideSummerCard,
// recordAction, release on failure) and apps/web/lib/ovie/inbox.server.ts
// (recordOvieInboxDecision: Summer's own route, then recordSourceAction).
//
// Two stores, no shared transaction: Summer's card (the source, a
// compare-and-set: the first decision wins) and the queue item. Actors:
// - M1, M2: mobile sessions on the queue path (claim a 120 s lease, decide
//   the source, then record on the queue; release on failure);
// - W: Summer's own route (decide the source, then recordSourceAction);
// - the refill: a producer that no longer reports a decided card closes its
//   open item as expired (the backstop on every Inbox read).
// Sessions crash at any step. A lease expires only when its holder crashed,
// unless LIVE_BEYOND_LEASE (a live request outlasting its lease).
//
// Fixed behaviour (constants at their defaults):
// - MIRROR true: once the source committed, the queue close only mirrors it
//   and is not gated by another session's lease (`sourceDecided`). Before,
//   recordSourceAction (no holder) returned 'claimed' under a lease and left
//   the decided card open in the returned Inbox (a ghost card).
// - CAS_LEASE true: a lease-gated close carries the lease check in its own
//   conditional write. Before, the check was a prior read, so a claim landing
//   between the read and the close was overridden.
//
// Debt:
// - LIVE_BEYOND_LEASE true: decideApproval does not fence the source decision
//   with its lease; a request slower than 120 s (route maxDuration is the
//   300 s default) lets a second session claim and decide while the first
//   still decides (Summer's compare-and-set keeps one decision, but the lease
//   no longer means "only I decide") (JOV-17617).
// - CHECK_RECORDED true: when the refill (or a crash between the two stores)
//   closes the item before the mirror, the queue keeps `expired` while the
//   source says approve/reject: the queue's audit line loses the decision,
//   and decideApproval answers approval_changed for a decision that landed
//   (JOV-17617).
//
// Invariants:
// - queueNeverContradictsSource: a decided queue item carries the source's
//   decision. No auto-approve: nothing decides the queue without the source.
// - noGhostCard: once every session has finished, a decided card is not open
//   (after a crash between the stores, once the refill ran).
// - noGatedCloseUnderOthersLease: a lease-gated close never lands while
//   another session holds a live lease.
// - noSourceDecisionUnderOthersLease: a queue-path session decides the source
//   only while no other session holds a live lease. (Summer's own route has
//   no lease by design: the source is the authority.)
// - queueRecordsSourceDecision (debt, CHECK_RECORDED): the settled queue item
//   is `decided`, never `expired`, for a decided card.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Session = 'M1' | 'M2';
type Holder = 'none' | 'M1' | 'M2';
type Decision = 'none' | 'approve' | 'reject';
type Verb = 'approve' | 'reject';
type ItemState = 'open' | 'decided' | 'expired';
type MPc =
  | 'idle'
  | 'claimed'
  | 'sourced'
  | 'checked'
  | 'failed'
  | 'done'
  | 'crashed';
type WPc = 'idle' | 'sourced' | 'checked' | 'done';

const MIRROR = true;
const CAS_LEASE = true;
const LIVE_BEYOND_LEASE = false;
const CHECK_RECORDED = false;
const CRASH = true;

let src: Decision = 'none';
let item: ItemState = 'open';
let idec: Decision = 'none';
let holder: Holder = 'none';
let leaseLive = false;
let pcM1: MPc = 'idle';
let pcM2: MPc = 'idle';
let decM1: Decision = 'none';
let decM2: Decision = 'none';
let pcW: WPc = 'idle';
let decW: Decision = 'none';
let crashAfterSource = false;
let refilledAfterCrash = false;
let gatedUnderLease = false;
let sourceUnderLease = false;

const pcOf = (m: Session) => (m === 'M1' ? pcM1 : pcM2);
const setPc = (m: Session, p: MPc) => {
  if (m === 'M1') pcM1 = p;
  else pcM2 = p;
};
const decOf = (m: Session) => (m === 'M1' ? decM1 : decM2);
const setDec = (m: Session, d: Decision) => {
  if (m === 'M1') decM1 = d;
  else decM2 = d;
};
// isLeasedByOther, for a caller holding `who` ('none' for Summer's route).
const leasedByOther = (who: Holder) =>
  holder !== 'none' && holder !== who && leaseLive;

const closeDecided = (d: Decision) => {
  item = 'decided';
  idec = d;
  holder = 'none';
  leaseLive = false;
};
// A failed decide returns its error; `finally` then releases its claim.
const failSession = (m: Session) => {
  setPc(m, 'failed');
};

export const release = (m: Session) => {
  if (pcOf(m) !== 'failed') return;
  if (holder === m) {
    holder = 'none';
    leaseLive = false;
  }
  setPc(m, 'done');
};

// decideApproval: claim (one conditional UPDATE on the lease).
export const claim = (m: Session) => {
  if (pcOf(m) !== 'idle') return;
  if (item !== 'open') {
    setPc(m, 'done'); // already decided or closed: answered from the item
    return;
  }
  if (leasedByOther(m)) {
    setPc(m, 'done'); // approval_changed
    return;
  }
  holder = m;
  leaseLive = true;
  setPc(m, 'claimed');
};

// decideSummerCard: Summer's compare-and-set.
export const decideSource = (m: Session, d: Verb) => {
  if (pcOf(m) !== 'claimed') return;
  if (leasedByOther(m)) sourceUnderLease = true;
  if (src === 'none') src = d;
  else if (src !== d) {
    failSession(m); // decision_conflict
    return;
  }
  setDec(m, d); // recorded (or a duplicate of the same decision)
  setPc(m, 'sourced');
};

// recordAction, step 1: read the item (and, lease-gated, check the lease).
export const recordRead = (m: Session) => {
  if (pcOf(m) !== 'sourced') return;
  if (!MIRROR && item === 'open' && leasedByOther(m)) {
    failSession(m); // 'claimed' -> approval_changed, source already decided
    return;
  }
  setPc(m, 'checked');
};

// recordAction, step 2: the conditional close.
export const recordClose = (m: Session) => {
  if (pcOf(m) !== 'checked') return;
  if (item === 'open') {
    const gated = !MIRROR;
    if (gated && CAS_LEASE && leasedByOther(m)) {
      failSession(m);
      return;
    }
    if (gated && leasedByOther(m)) gatedUnderLease = true;
    closeDecided(decOf(m));
    setPc(m, 'done');
    return;
  }
  // Closed before us: a replay of the same decision is recorded, else conflict.
  if (item === 'decided' && idec === decOf(m)) setPc(m, 'done');
  else failSession(m);
};

export const crash = (m: Session) => {
  if (!CRASH) return;
  const p = pcOf(m);
  if (p === 'idle' || p === 'done' || p === 'crashed' || p === 'failed') return;
  if (p === 'sourced' || p === 'checked') crashAfterSource = true;
  setPc(m, 'crashed'); // its lease stays until it expires
};

// The lease lapses: only a crashed holder's, unless a live one can outlast it.
export const leaseExpires = () => {
  if (holder === 'none' || !leaseLive) return;
  const p = holder === 'M1' ? pcM1 : pcM2;
  if (p !== 'crashed' && !LIVE_BEYOND_LEASE) return;
  leaseLive = false;
};

// Summer's own route decides the card.
export const routeDecide = (d: Verb) => {
  if (pcW !== 'idle') return;
  if (src !== 'none') {
    pcW = 'done'; // already decided: no queue action
    return;
  }
  src = d;
  decW = d;
  pcW = 'sourced';
};

// recordSourceAction -> recordAction with no holder: read step.
export const routeRead = () => {
  if (pcW !== 'sourced') return;
  if (!MIRROR && item === 'open' && leasedByOther('none')) {
    pcW = 'done'; // 'claimed': the returned Inbox still shows the card
    return;
  }
  pcW = 'checked';
};

export const routeClose = () => {
  if (pcW !== 'checked') return;
  if (item === 'open') {
    const gated = !MIRROR;
    if (gated && CAS_LEASE && leasedByOther('none')) {
      pcW = 'done';
      return;
    }
    if (gated && leasedByOther('none')) gatedUnderLease = true;
    closeDecided(decW);
  }
  pcW = 'done';
};

// The refill: the producer no longer reports a decided card; its open item
// closes as expired.
export const refill = () => {
  if (item !== 'open' || src === 'none') return;
  item = 'expired';
  holder = 'none';
  leaseLive = false;
  if (crashAfterSource) refilledAfterCrash = true;
};

const settledM = (p: MPc) => p === 'idle' || p === 'done' || p === 'crashed';
const settled = () =>
  settledM(pcM1) &&
  settledM(pcM2) &&
  (pcW === 'idle' || pcW === 'done') &&
  (!crashAfterSource || refilledAfterCrash);

export const queueNeverContradictsSource = () =>
  item !== 'decided' || idec === src;
export const noGhostCard = () =>
  !(settled() && src !== 'none' && item === 'open');
export const noGatedCloseUnderOthersLease = () => !gatedUnderLease;
export const noSourceDecisionUnderOthersLease = () => !sourceUnderLease;
export const queueRecordsSourceDecision = () =>
  !CHECK_RECORDED || !(settled() && src !== 'none' && item === 'expired');
