/**
 * Linear labels that ask Tim for an accept/decline answer. The Inbox
 * producer, the webhook sync and the decision write-back read only these, so
 * one Inbox tap always answers the whole ask.
 */
export const NEEDS_TIM_BINARY_LABELS = Object.freeze(
  /** @type {const} */ (['needs-tim', 'quality-gap:needs-tim'])
);

/**
 * Every Linear label that asks Tim for a decision, for the inbox coverage
 * metric (scripts/lib/inbox-coverage.mjs). `tim-action-required` asks offer
 * several options and read an "Answered in Ovie:" reply, so the Inbox does not
 * surface them yet and the metric counts them as uncovered. Retired hold
 * labels (`needs-human-decision`, `human-review-required`) are neither.
 */
export const NEEDS_TIM_DECISION_REQUEST_LABELS = Object.freeze(
  /** @type {const} */ ([...NEEDS_TIM_BINARY_LABELS, 'tim-action-required'])
);

/**
 * @param {string | null | undefined} name
 * @returns {boolean}
 */
export function isNeedsTimBinaryLabel(name) {
  return (
    typeof name === 'string' &&
    NEEDS_TIM_BINARY_LABELS.some(label => label === name)
  );
}
