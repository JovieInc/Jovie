// api-budget: github-actions-token 12/hr - derived green-to-enqueue observer; at most ten timing reads per twenty-minute liveness loop
import { GITHUB_API } from '../../packages/api-client/github.ts';
import { ADMISSION_BLOCKING_LABELS } from './admission-hold-labels.mjs';
import {
  DEFECT_HOLD_CLASSES,
  queueRemovalHold,
  readGreenEnqueueCandidates,
  requiredGreenAt,
} from './green-enqueue-admission.mjs';

const ADMISSION_BLOCKING = new Set(ADMISSION_BLOCKING_LABELS);
const GREEN_TIMING_MAX_PRS = 10;
const TIMEOUT_MS = 10_000;

export async function observeGreenToEnqueue(
  receipt,
  { fetchImpl, token, nowMs, apiUrl = GITHUB_API }
) {
  if (!token) return { ok: false, reason: 'green-enqueue-token-missing' };
  const checks = receipt.requiredChecks ?? [];
  if (!checks.length) return { ok: false, reason: 'required-checks-missing' };
  const scan = await readGreenEnqueueCandidates(receipt, {
    fetchImpl,
    token,
    nowMs,
    apiUrl,
    timeoutMs: TIMEOUT_MS,
  });
  if (!scan.ok) return scan;
  const green = scan.prs;
  const drafts = green.filter(pr => pr.isDraft).map(pr => pr.number);
  const waiting = [];
  const held = [];
  const labelHeld = [];
  const removalHeld = [];
  const ready = [];
  for (const pr of green.filter(row => !row.isDraft)) {
    if (
      pr.labels.nodes.some(label =>
        ADMISSION_BLOCKING.has(label.name.toLowerCase())
      )
    )
      labelHeld.push(pr.number);
    else if (queueRemovalHold(pr)) removalHeld.push(pr.number);
    else ready.push(pr);
  }
  for (const pr of ready.slice(0, GREEN_TIMING_MAX_PRS)) {
    const timing = await requiredGreenAt(receipt.repo, pr.headRefOid, checks, {
      fetchImpl,
      token,
      apiUrl,
      nowMs,
    });
    if (!timing.ok)
      return {
        ...timing,
        reason:
          ('reason' in timing ? timing.reason : null) ??
          'green-enqueue-checks-unreadable',
      };
    if (timing.greenAt === null) continue;
    if (DEFECT_HOLD_CLASSES.has(timing.holdClass ?? '')) held.push(pr.number);
    else waiting.push({ number: pr.number, greenAt: timing.greenAt });
  }
  waiting.sort((a, b) => a.greenAt - b.greenAt);
  const listed = waiting
    .slice(0, 5)
    .map(row => `#${row.number}:${Math.round((nowMs - row.greenAt) / 60_000)}m`)
    .join(',');
  const reason = `ready-green-unqueued=${waiting.length}[${listed}];draft-green=${drafts.length}[${drafts
    .slice(0, 8)
    .map(n => `#${n}`)
    .join(
      ','
    )}];defect-held=${held.length}[${held.map(n => `#${n}`).join(',')}];label-held=${labelHeld.length}[${labelHeld.map(n => `#${n}`).join(',')}];removal-held=${removalHeld.length}[${removalHeld.map(n => `#${n}`).join(',')}]`;
  if (!waiting.length)
    return { ok: true, lastProofAt: new Date(nowMs).toISOString(), reason };
  return {
    ok: true,
    lastProofAt: new Date(waiting[0].greenAt).toISOString(),
    detailOnStale: true,
    reason,
  };
}
