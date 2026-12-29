/** JOV-18432: main may only move through the native GitHub merge queue. */

export const MERGE_QUEUE_WRITER_ACTOR = 'github-merge-queue[bot]';

/**
 * Decide whether a push to main is an allowed queue landing.
 *
 * @param {{
 *   pushActor?: string,
 *   queueProven?: boolean,
 *   eventName?: string,
 *   ref?: string,
 * }} input
 */
export function evaluateMainMergeQueueWriterGuard(input = {}) {
  const eventName = String(input.eventName ?? '');
  const ref = String(input.ref ?? '');
  if (eventName !== 'push' || ref !== 'refs/heads/main') {
    return { ok: true, skipped: true, reason: 'not-main-push' };
  }

  const actor = String(input.pushActor ?? '').trim();
  if (actor === MERGE_QUEUE_WRITER_ACTOR) {
    return { ok: true, reason: 'merge-queue-bot-push', pushActor: actor };
  }
  if (input.queueProven === true) {
    return { ok: true, reason: 'exact-merge-group-proof', pushActor: actor };
  }

  return {
    ok: false,
    reason: 'main-commit-without-merge-queue',
    pushActor: actor,
  };
}
