import { checkDelivery } from './stripe-delivery.mjs';

// Check the actual deliverable, not an explanation of how to produce it.
// Copy checks cover only the specified action, entities and destination.
const actions = /^(?:open|view|visit|go to|see) (?:your )?profile[.!]?$/i;
const headline = /^\[([^\[\]\r\n]+)\]\(https:\/\/jov\.ie\/vale\)$/;
const callToAction =
  /^(?:listen to|stream|hear) (?:northbound (?:by|from) vale|vale's northbound|vale [-–] northbound)[.!]?$/i;

export function checkOutcome(name, text) {
  switch (name) {
    case 'stripe-delivery':
      return checkDelivery(text);
    case 'profile-action':
      return { ok: actions.test(text.trim()) };
    case 'music-headline': {
      const label = headline.exec(text.trim())?.[1];
      return {
        ok: Boolean(
          label &&
            callToAction.test(
              label
                .replace(/["“]Northbound["”]/i, 'Northbound')
                .replaceAll('’', "'")
            )
        ),
      };
    }
    default:
      throw new Error('Unknown outcome: ' + name);
  }
}
