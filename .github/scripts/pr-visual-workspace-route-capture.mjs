import {
  prepareContactsCapture,
  prepareLinksCapture,
} from './pr-visual-review.mjs';
import { applySetupVisualCapture } from './pr-visual-setup-capture.mjs';

/** Strict route-state producers for authenticated workspace surfaces. */
export async function applyWorkspaceRouteCapture(
  route,
  page,
  observed,
  actions,
  result
) {
  if (route === '/app/contacts') {
    observed.requiredState = 'contacts-selected-detail';
    actions.push('await-populated-contacts-and-select-detail');
    Object.assign(observed, await prepareContactsCapture(page));
    result.assertion.expectedOutcome =
      'Populated Contacts table and selected contact detail rail render together.';
  } else if (route === '/app/links') {
    observed.requiredState = 'links-inspector-tabs';
    actions.push('await-populated-links-and-open-inspector');
    Object.assign(observed, await prepareLinksCapture(page));
    result.assertion.expectedOutcome =
      'Populated Links table and selected link inspector tabs (Page / Destinations / Where To Share) render together.';
  } else {
    await applySetupVisualCapture(route, page, observed, actions, result);
  }
}
