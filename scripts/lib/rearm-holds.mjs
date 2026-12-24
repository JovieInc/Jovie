// The holds that keep a merge-group victim out of the queue. One rule for the
// rearm plan and for the live re-read just before the enqueue (JOV-7708).
import { ADMISSION_BLOCKING_LABELS } from './admission-hold-labels.mjs';
import { hasParkMarker } from './auto-ready-provenance.mjs';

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

/** The reason this PR is held, or an empty string. */
export function rearmHold({ parked, labelsTruncated, labels }) {
  if (parked) return 'park-marker';
  if (labelsTruncated) return 'labels';
  if ((labels ?? []).some(label => BLOCKING.has(label))) {
    return 'blocking-label';
  }
  return '';
}
