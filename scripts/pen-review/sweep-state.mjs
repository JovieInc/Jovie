import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { frameDigest, isProposalFrame } from './frame-identity.mjs';
import { frameTrees, listFrames } from './pen-bridge.mjs';

export const MAX_SWEEP_ATTEMPTS = 3;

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
  proposals = null,
  list = listFrames,
  read = frameTrees,
  statePath = join(STATE_DIR, 'sweep-state.json'),
  queuePath = join(STATE_DIR, 'queue.json'),
} = {}) {
  const state = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : {};
  const queued = existsSync(queuePath)
    ? JSON.parse(readFileSync(queuePath, 'utf8'))
    : [];
  const frames = list().filter(
    n => n.d <= 2 && isProposalFrame(n) && n.w <= 2000 && n.h <= 2400
  );
  const ids = [...new Set([...frames.map(f => f.id), ...queued])];
  const trees = read(ids).filter(t => !t.missing);
  const sequences = new Map(
    trees.map(t => [t.id, proposals?.sequence(t.id) ?? 0])
  );
  return {
    sequences,
    state,
    statePath,
    targets: trees
      .filter(
        t =>
          shouldReview(t, state[t.id]) ||
          sequences.get(t.id) > (state[t.id]?.pinSeq ?? 0) ||
          (proposals &&
            isProposalFrame(t) &&
            !proposals.latest(t.id) &&
            state[t.id]?.verdict === 'pass')
      )
      .map(t => t.id),
    trees,
  };
}

/** A changed frame starts fresh; unchanged infrastructure failures get bounded retries. */
export function shouldReview(tree, previous) {
  return (
    previous?.digest !== frameDigest(tree) ||
    (['render-untrusted', 'error'].includes(previous?.verdict) &&
      (previous.attempts ?? 0) < MAX_SWEEP_ATTEMPTS)
  );
}

export async function reviewBatch(ids, sweep, opts, reviewFrame, ledger) {
  const results = [];
  for (const id of ids) {
    const startedAt = new Date().toISOString();
    let rec;
    try {
      rec = await reviewFrame(id, opts);
    } catch (error) {
      // One frame's infrastructure failure never stops the batch.
      ledger({
        stage: 'pen-review-frame',
        startedAt,
        frame: id,
        verdict: 'error',
        error: String(error.message).slice(0, 200),
        finishedAt: new Date().toISOString(),
      });
      results.push({
        id,
        verdict: 'error',
        error: String(error.message).slice(0, 200),
      });
      recordSweepAttempt(sweep, id, { verdict: 'error' });
      continue;
    }
    results.push({
      id,
      name: rec.frame.name,
      verdict: rec.verdict,
      rounds: rec.rounds.length,
      nextFix: rec.nextFix?.message,
      proposal: rec.proposal,
    });
    if (sweep && rec.verdict === 'pass') sweep.sequences.set(id, rec.pinSeq);
    recordSweepAttempt(sweep, id, rec);
  }
  return { results };
}
