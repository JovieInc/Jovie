/** Linear labels that ask Tim for an accept/decline answer. */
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
