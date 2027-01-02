import { NEEDS_TIM_BINARY_LABELS } from '../linear/needs-tim-labels.mjs';

export {
  NEEDS_TIM_BINARY_LABELS,
  NEEDS_TIM_DECISION_REQUEST_LABELS,
} from '../linear/needs-tim-labels.mjs';

/**
 * The Inbox producer, the webhook sync and the decision write-back read only
 * the accept/decline labels, so one Inbox tap always answers the whole ask.
 *
 * @param {string | null | undefined} name
 * @returns {boolean}
 */
export function isNeedsTimBinaryLabel(name) {
  return (
    typeof name === 'string' &&
    NEEDS_TIM_BINARY_LABELS.some(label => label === name)
  );
}
