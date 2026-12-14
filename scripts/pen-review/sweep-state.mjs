import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { frameDigest, isProposalFrame } from './frame-identity.mjs';
import { frameTrees, listFrames } from './pen-bridge.mjs';

export const MAX_SWEEP_ATTEMPTS = 3;

export function shouldReview(tree, previous) {
  return (
    previous?.digest !== frameDigest(tree) ||
    (['render-untrusted', 'error'].includes(previous?.verdict) &&
      (previous.attempts ?? 0) < MAX_SWEEP_ATTEMPTS)
  );
}

/** Persist failures as well as receipts so restarts cannot reset the retry budget. */
export function recordSweepAttempt(sweep, id, receipt) {
  if (!sweep) return;
  const digest =
    receipt.digestAfter ?? frameDigest(sweep.trees.find(t => t.id === id));
  const previous = sweep.state[id];
  sweep.state[id] = {
    ...(sweep.sequences ? { pinSeq: sweep.sequences.get(id) } : {}),
    digest,
    verdict: receipt.verdict,
    attempts: (previous?.digest === digest ? (previous.attempts ?? 0) : 0) + 1,
    at: new Date().toISOString(),
  };
  writeFileSync(sweep.statePath, `${JSON.stringify(sweep.state, null, 2)}\n`);
}

export const STATE_DIR =
  process.env.PEN_REVIEW_STATE ||
  join(homedir(), '.local/state/jovie-pen-review');

/** PROPOSAL frames (plus the explicit queue) whose content changed since their last review. */
export function sweepTargets({
  statePath = join(STATE_DIR, 'sweep-state.json'),
  queuePath = join(STATE_DIR, 'queue.json'),
} = {}) {
  const state = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : {};
  const queued = existsSync(queuePath)
    ? JSON.parse(readFileSync(queuePath, 'utf8'))
    : [];
  const frames = listFrames().filter(
    n => n.d <= 2 && isProposalFrame(n) && n.w <= 2000 && n.h <= 2400
  );
  const ids = [...new Set([...frames.map(f => f.id), ...queued])];
  const trees = frameTrees(ids).filter(t => !t.missing);
  return {
    state,
    statePath,
    targets: trees.filter(t => shouldReview(t, state[t.id])).map(t => t.id),
    trees,
  };
}
