import { ADMISSION_BLOCKING_LABELS } from './admission-hold-labels.mjs';

export function blockedHead(node) {
  const rollup = node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
  return (
    node.mergeable === 'CONFLICTING' ||
    node.mergeStateStatus === 'DIRTY' ||
    node.reviewDecision === 'CHANGES_REQUESTED' ||
    (node.mergeStateStatus === 'BLOCKED' &&
      ['FAILURE', 'ERROR'].includes(rollup))
  );
}

export function recordReadySlot(stats, pr, now, queued, repair) {
  stats.open.push(pr.number);
  const blocked =
    now >= pr.observedAt &&
    (pr.blocked || pr.labels.some(l => ADMISSION_BLOCKING_LABELS.includes(l)));
  if (!queued && (blocked || repair)) return;
  const ready = pr.events.findLast(e => e.type === 'ready' && e.at <= now);
  stats.slots.push({
    number: pr.number,
    queued,
    at: ready?.at ?? pr.createdAt,
  });
}

export function compareReadySlots(a, b) {
  return (
    Number(b.queued) - Number(a.queued) || a.at - b.at || a.number - b.number
  );
}
