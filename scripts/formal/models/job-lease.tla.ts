// TLA-ts model: lease-based job queues (one job, two workers).
//
// MODE "ingestion" mirrors apps/web/lib/ingestion/scheduler.ts:
// claimPendingJobs requeues a 'processing' job untouched for 20 minutes
// (expire), then claims pending jobs FOR UPDATE SKIP LOCKED, incrementing
// attempts; succeedJob / failJob finish the job, failJob retries back to
// pending while attempts < maxAttempts. The claim's attempts value is the
// fencing token: with FENCED the finish writes carry
// WHERE status = 'processing' AND attempts = <claimed attempts>.
//
// MODE "workflow" mirrors
// apps/web/lib/connectors/workflows/process-workflow-runs.ts
// and the completion helpers it calls (markWorkflowCompleted /
// markWorkflowFailed in apps/web/lib/connectors/workflows/
// execute-approved-action.ts): a claim takes a queued run, or re-claims a
// running run whose 10-minute lease expired; completion is a CAS on
// status = 'running' only. FENCED would add the claim (claimedAt) to it.
//
// Workers crash at any point (crash) and are slow at any point. Lease expiry
// is its own action. LIVE_BEYOND_LEASE says whether a live worker can still
// hold its claim when the lease expires. In production it cannot: Vercel ends
// each invocation at maxDuration (300 s for both crons, 60 s for the
// /api/cron/frequent fallback) and the leases are 10 and 20 minutes, so only
// a crashed worker's lease expires. FENCED makes correctness independent of
// that coupling.
//
// Invariants:
// - onlyLeaseHolderFinishes: no finish write from a worker whose claim was
//   superseded (requeued or re-claimed) ever lands.
// - completesAtMostOnce: the job is marked succeeded at most once.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Worker = 'A' | 'B';
type Status = 'pending' | 'processing' | 'succeeded' | 'failed';

const MODE = 'ingestion' as string;
const FENCED = true as boolean;
const LIVE_BEYOND_LEASE = false as boolean;
const MAX_ATTEMPTS = 3 as number;

let status: Status = 'pending';
let attempts = 0; // claim counter: ingestion attempts / workflow claimedAt
let holdA = 0; // claim token the worker holds; 0 = none (idle or crashed)
let holdB = 0;
let staleWrite = false;
let completions = 0;

const holdOf = (w: Worker) => (w === 'A' ? holdA : holdB);
const setHold = (w: Worker, t: number) => {
  if (w === 'A') holdA = t;
  else holdB = t;
};
// A live worker still holds the current claim.
const leaseLive = () => holdA === attempts || holdB === attempts;
const leaseExpirable = () => LIVE_BEYOND_LEASE || !leaseLive();

// Claim: a pending job, or (workflow) a running run whose lease expired.
export const claim = (w: Worker) => {
  if (holdOf(w) !== 0 || attempts >= MAX_ATTEMPTS) return;
  const reclaim = MODE === 'workflow' && status === 'processing';
  if (status !== 'pending' && !reclaim) return;
  if (reclaim && !leaseExpirable()) return;
  attempts += 1;
  status = 'processing';
  setHold(w, attempts);
};

// Ingestion: the stuck sweep requeues a processing job past the window.
export const expire = () => {
  if (MODE !== 'ingestion' || status !== 'processing') return;
  if (!leaseExpirable()) return;
  status = 'pending';
};

export const crash = (w: Worker) => {
  setHold(w, 0);
};

// The worker finishes its job: ok = success, else a (retryable) failure.
export const finish = (w: Worker, ok: boolean) => {
  const t = holdOf(w);
  if (t === 0) return;
  setHold(w, 0);
  const current = status === 'processing' && attempts === t;
  let lands: boolean;
  if (MODE === 'ingestion') {
    lands = FENCED ? current : true; // before the fix: WHERE id only
  } else {
    lands = status === 'processing' && (!FENCED || attempts === t);
  }
  if (!lands) return;
  if (!current) staleWrite = true;
  if (ok) {
    status = 'succeeded';
    completions += 1;
  } else if (MODE === 'ingestion' && attempts < MAX_ATTEMPTS) {
    status = 'pending';
  } else {
    status = 'failed';
  }
};

export const onlyLeaseHolderFinishes = () => !staleWrite;
export const completesAtMostOnce = () => completions <= 1;
