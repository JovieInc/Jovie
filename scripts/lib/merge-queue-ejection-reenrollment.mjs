export function isAutomaticQueueRemoval(event) {
  const reason = String(event?.reason || '').toLowerCase();
  const actor = event?.actor;
  return (
    reason === 'failed_checks' ||
    (reason === 'manual' &&
      (actor?.__typename === 'Bot' ||
        /\[bot\]$/i.test(String(actor?.login || ''))))
  );
}

export function countAutomaticQueueRemovals(events, headCommittedAt) {
  return (Array.isArray(events) ? events : []).filter(
    event =>
      event?.__typename === 'RemovedFromMergeQueueEvent' &&
      (!headCommittedAt || event.createdAt > headCommittedAt) &&
      (isAutomaticQueueRemoval(event) ||
        (typeof event.reason === 'string' &&
          event.reason.toLowerCase() === 'checks_timed_out'))
  ).length;
}

export function automaticEjectionReenrollment({
  removedUnchangedHead,
  automaticRemoval,
  humanDequeued,
  failureDeferred = false,
  failureBeforeReenroll,
  failure,
  automaticRemovalsOnHead,
  maxRemovals,
  lastRemoval,
  dwellMs,
  now = Date.now(),
}) {
  return (
    Boolean(removedUnchangedHead) &&
    automaticRemoval &&
    !humanDequeued &&
    !failureDeferred &&
    failureBeforeReenroll === 'allow' &&
    failure.action === 'block' &&
    [
      'removed-without-recovery-intent',
      'no-current-admission-recovery',
    ].includes(failure.reason) &&
    automaticRemovalsOnHead < maxRemovals &&
    now - Date.parse(lastRemoval) >= dwellMs
  );
}

// JOV-17667: #28954 sat CLEAN for 33h after one native `checks_timed_out`
// removal at an unchanged head. A timeout is the queue's own removal, but a
// head that keeps timing out holds every group behind it for the whole
// timeout, so only the first removal on a head may be a timeout re-enroll;
// a mixed or repeated history still waits for recovery intent (#29069).
export function isRetryableQueueRemoval({
  reason,
  actor = undefined,
  removalsOnHead,
}) {
  if (isAutomaticQueueRemoval({ reason, actor })) return true;
  return (
    String(reason || '').toLowerCase() === 'checks_timed_out' &&
    Number.isInteger(removalsOnHead) &&
    removalsOnHead <= 1
  );
}

// Lane labels a bot writes beside its own dequeue. When the same bot class
// later removes one (the lanes clear lane-fix-conflict only on a
// required-green head), that is the release of that dequeue, like removing a
// stop label. #29161 was dequeued twice for lane-fix-conflict, the label was
// cleared, and those dequeues spent its re-enroll cap instead.
export const DEQUEUE_RELEASE_LABELS = Object.freeze([
  'lane-fix-conflict',
  'lane-fix-dequeued',
]);

export function manualRemovalReleased({
  lastRemoval,
  removalActor,
  releases,
  blocking,
}) {
  if (typeof lastRemoval !== 'string' || !lastRemoval) return false;
  const botRemoval =
    removalActor?.__typename === 'Bot' ||
    /\[bot\]$/i.test(String(removalActor?.login || ''));
  return (Array.isArray(releases) ? releases : []).some(event => {
    if (typeof event?.createdAt !== 'string' || event.createdAt <= lastRemoval)
      return false;
    const label = String(event.label?.name || '').toLowerCase();
    return (
      blocking.has(label) ||
      (botRemoval && DEQUEUE_RELEASE_LABELS.includes(label))
    );
  });
}
