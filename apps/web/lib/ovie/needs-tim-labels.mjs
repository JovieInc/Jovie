/**
 * Linear labels that route a JOV issue to the founder. The Inbox producer,
 * the webhook sync, the decision write-back and the inbox coverage metric
 * (scripts/lib/inbox-coverage.mjs) all read this one list, so a label that
 * asks for Tim is never counted by one and missed by another.
 */
export const NEEDS_TIM_LABELS = Object.freeze(
  /** @type {const} */ ([
    'needs-tim',
    'needs-human-decision',
    'tim-action-required',
    'human-review-required',
    'quality-gap:needs-tim',
  ])
);

/**
 * @param {string | null | undefined} name
 * @returns {boolean}
 */
export function isNeedsTimLabel(name) {
  return (
    typeof name === 'string' && NEEDS_TIM_LABELS.some(label => label === name)
  );
}
