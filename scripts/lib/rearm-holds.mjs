// The holds that keep a merge-group victim out of the queue. One rule for the
// rearm plan and for the live re-read just before the enqueue (JOV-7708).
import { ADMISSION_BLOCKING_LABELS } from './admission-hold-labels.mjs';
import { hasParkMarker } from './auto-ready-provenance.mjs';
import { deterministicSourceHeld } from './merge-group-hold-receipts.mjs';

// Rearming a held PR enqueues it, and a held member fails every group.
const BLOCKING = new Set(ADMISSION_BLOCKING_LABELS);

export function rearmHoldFields(pullRequest) {
  return {
    parked: hasParkMarker(pullRequest?.body),
    labelsTruncated: pullRequest?.labels?.pageInfo?.hasNextPage === true,
    labels: (pullRequest?.labels?.nodes ?? []).map(label =>
      String(label.name ?? '').toLowerCase()
    ),
  };
}

/**
 * The head's statuses with the verdict of any failure hold on it. Company
 * guards and CI are separate runs, so the hold may come from a run the rearm
 * job knows nothing about (JOV-18244).
 * @param {(path: string) => { rows: any[], truncated: boolean }} readPages
 * @param {string} repository
 * @param {string | undefined} headSha
 */
export function headStatusFields(readPages, repository, headSha) {
  try {
    const { rows, truncated } = headSha
      ? readPages(`repos/${repository}/commits/${headSha}/statuses`)
      : { rows: [], truncated: false };
    return {
      statuses: rows,
      statusesTruncated: truncated,
      statusesUnreadable: false,
      sourceHeld: deterministicSourceHeld(rows, repository),
    };
  } catch {
    return {
      statuses: [],
      statusesTruncated: false,
      statusesUnreadable: true,
      sourceHeld: false,
    };
  }
}

/** The reason this PR is held, or an empty string. */
export function rearmHold({
  parked,
  labelsTruncated,
  labels,
  statusesUnreadable,
  statusesTruncated,
  sourceHeld,
}) {
  if (parked) return 'park-marker';
  if (labelsTruncated) return 'labels';
  if ((labels ?? []).some(label => BLOCKING.has(label))) {
    return 'blocking-label';
  }
  if (statusesUnreadable) return 'statuses-unreadable';
  if (statusesTruncated) return 'evidence-truncated';
  if (sourceHeld) return 'deterministic-source-hold';
  return '';
}
