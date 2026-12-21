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
