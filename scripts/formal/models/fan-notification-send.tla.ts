// TLA-ts model: release-day fan email/SMS sends (two senders).
//
// Mirrors apps/web/app/api/cron/send-release-notifications/route.ts:
// fetchPendingNotifications snapshots pending rows; a sender may cancel a row
// before claiming it (release moved, ineligible, wrong segment); claimNotification
// moves pending -> sending (updatedAt = the claim); the send goes through
// sendNotification (apps/web/lib/notifications/service.ts), which reserves
// the creator's daily quota (apps/web/lib/notifications/quota.ts) and calls the
// provider; updateNotificationStatus records the outcome.
// recoverStuckNotifications returns rows stuck in 'sending' for 10 minutes.
//
// Senders crash at any step and can be slow; recovery (lease expiry) is its
// own action. LIVE_BEYOND_LEASE: a live sender still holds its claim when
// recovery fires. In production it cannot (maxDuration 120 s here, 60 s via
// /api/cron/frequent, timeout 10 minutes), but a crash between the provider
// call and the status write is always possible, and Vercel can deliver one
// cron twice, so two senders overlap.
//
// Fixes, each with a probe constant that restores the old behaviour:
// - IDEMPOTENCY_KEY: emails carry fan-release-notification:<id>; the provider
//   (Resend, 24 h window) sends one email per key.
// - SMS_RECOVERY_FAILS: Twilio takes no key, so a stuck SMS row fails rather
//   than being sent again.
// - FENCED_WRITES: a pre-claim write lands only on a pending row; a post-claim
//   write only while the row is 'sending' under this sender's claim.
// - ATOMIC_QUOTA: the quota is one conditional reservation before the send;
//   before, checkQuota read the counter and incrementQuota ran after the send.
//
// Invariants:
// - atMostOneMessagePerFan: the provider delivers each notification at most once.
// - staleClaimNeverOverwrites: no status write from a superseded claim lands.
// - sentRecordIsFinal: a row recorded as sent is never rewritten (cancelled
//   or failed) by another sender's write. A crash after the provider call
//   can still leave a delivered row unrecorded; that is what the idempotency
//   key and the SMS recovery rule cover.
// - quotaCapHolds: deliveries never pass the creator's daily cap.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Sender = 'A' | 'B';
type Row = 0 | 1;
type Status = 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';
type Phase = 'idle' | 'fetched' | 'claimed' | 'reserved' | 'sent';

const CHANNEL = 'email' as string;
const ROWS = 1 as number;
const QUOTA_CAP = 9 as number;
const LIVE_BEYOND_LEASE = false as boolean;
const IDEMPOTENCY_KEY = true as boolean;
const SMS_RECOVERY_FAILS = true as boolean;
const FENCED_WRITES = true as boolean;
const ATOMIC_QUOTA = true as boolean;
const MAX_CLAIMS = 3 as number;

let status: Status[] = ['pending', 'pending'];
let claimOf: number[] = [0, 0]; // the row's current claim (updatedAt)
let delivered: number[] = [0, 0];
let keyUsed: boolean[] = [false, false];
let claims = 0;
let quotaUsed = 0;
let deliveries = 0;
let staleWrite = false;
let overwroteSent = false;

let phaseA: Phase = 'idle';
let phaseB: Phase = 'idle';
let rowA = 0;
let rowB = 0;
let tokenA = 0; // claim this sender holds; 0 = none
let tokenB = 0;

const phaseOf = (s: Sender) => (s === 'A' ? phaseA : phaseB);
const rowOf = (s: Sender) => (s === 'A' ? rowA : rowB);
const tokenOf = (s: Sender) => (s === 'A' ? tokenA : tokenB);
const setSender = (s: Sender, phase: Phase, row: number, token: number) => {
  if (s === 'A') {
    phaseA = phase;
    rowA = row;
    tokenA = token;
  } else {
    phaseB = phase;
    rowB = row;
    tokenB = token;
  }
};
const setAt = <T>(xs: T[], i: number, v: T) =>
  xs.map((x, j) => (j === i ? v : x));
const idle = (s: Sender) => setSender(s, 'idle', 0, 0);

// updateNotificationStatus. `claimed` = written after this sender's claim.
const writeStatus = (s: Sender, next: Status, claimed: boolean) => {
  const r = rowOf(s);
  const t = tokenOf(s);
  const holds = status[r] === 'sending' && claimOf[r] === t;
  let lands: boolean;
  if (!FENCED_WRITES)
    lands = true; // before: WHERE id only
  else if (claimed) lands = holds;
  else lands = status[r] === 'pending';
  if (!lands) return;
  if (claimed && !holds) staleWrite = true;
  if (status[r] === 'sent' && next !== 'sent') overwroteSent = true;
  status = setAt(status, r, next);
};

export const fetch = (s: Sender, r: Row) => {
  if (r >= ROWS || phaseOf(s) !== 'idle' || status[r] !== 'pending') return;
  setSender(s, 'fetched', r, 0);
};

// A pre-claim decision on the fetched snapshot (release moved, ineligible).
export const cancelBeforeClaim = (s: Sender) => {
  if (phaseOf(s) !== 'fetched') return;
  writeStatus(s, 'cancelled', false);
  idle(s);
};

export const claim = (s: Sender) => {
  if (phaseOf(s) !== 'fetched') return;
  const r = rowOf(s);
  if (status[r] !== 'pending' || claims >= MAX_CLAIMS) {
    idle(s);
    return;
  }
  claims += 1;
  status = setAt(status, r, 'sending');
  claimOf = setAt(claimOf, r, claims);
  setSender(s, 'claimed', r, claims);
};

// Quota gate in sendNotification.
export const reserveQuota = (s: Sender) => {
  if (phaseOf(s) !== 'claimed') return;
  if (quotaUsed >= QUOTA_CAP) {
    writeStatus(s, 'failed', true);
    idle(s);
    return;
  }
  if (ATOMIC_QUOTA) quotaUsed += 1; // conditional UPDATE ... RETURNING
  setSender(s, 'reserved', rowOf(s), tokenOf(s));
};

// The provider call; it may succeed and the sender still crash after it.
export const providerSend = (s: Sender) => {
  if (phaseOf(s) !== 'reserved') return;
  const r = rowOf(s);
  const dedup = CHANNEL === 'email' && IDEMPOTENCY_KEY && keyUsed[r];
  if (!dedup) {
    delivered = setAt(delivered, r, delivered[r] + 1);
    deliveries += 1;
  }
  keyUsed = setAt(keyUsed, r, true);
  if (!ATOMIC_QUOTA) quotaUsed += 1; // before: incrementQuota after the send
  setSender(s, 'sent', r, tokenOf(s));
};

export const recordSent = (s: Sender) => {
  if (phaseOf(s) !== 'sent') return;
  writeStatus(s, 'sent', true);
  idle(s);
};

// The provider call errored or timed out (outcome unknown to the sender).
export const recordFailed = (s: Sender) => {
  if (phaseOf(s) !== 'reserved') return;
  writeStatus(s, 'failed', true);
  idle(s);
};

export const crash = (s: Sender) => {
  if (phaseOf(s) === 'idle') return;
  idle(s);
};

// recoverStuckNotifications after the 10-minute timeout.
export const recover = (r: Row) => {
  if (r >= ROWS || status[r] !== 'sending') return;
  const held =
    (tokenA === claimOf[r] && phaseA !== 'idle') ||
    (tokenB === claimOf[r] && phaseB !== 'idle');
  if (held && !LIVE_BEYOND_LEASE) return;
  const fail = CHANNEL === 'sms' && SMS_RECOVERY_FAILS;
  status = setAt(status, r, fail ? 'failed' : 'pending');
};

export const atMostOneMessagePerFan = () => delivered.every(n => n <= 1);
export const staleClaimNeverOverwrites = () => !staleWrite;
export const sentRecordIsFinal = () => !overwroteSent;
export const quotaCapHolds = () => deliveries <= QUOTA_CAP;
