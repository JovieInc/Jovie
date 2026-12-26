// The repository is public, so a stop is named from these fixed lists only.
// Never publish the error itself: it can hold an address or a checkout link.
export const stages = [
  'before sign-in finished',
  'signed in',
  'public page',
  'public page name',
  'public page photo',
  'public page music',
  'public page picture',
  'release list',
  'audience numbers',
  'audience details',
  'live price list',
  'pricing page load',
  'pricing card',
  'pricing card price',
  'pricing picture',
  'pricing button',
  'upgrade page',
  'upgrade page price',
  'upgrade page picture',
  'checkout answer',
  'checkout answer not ok',
  'stripe page load',
  'stripe plan name',
  'stripe price',
  'stripe picture',
];
/** @type {[string, RegExp][]} */
export const kinds = [
  ['timeout', /Timeout|timed out/i],
  ['interrupted navigation', /interrupted by another|ERR_ABORTED/i],
  ['page replaced', /context was destroyed|not attached|detached/i],
  ['page closed', /has been closed|Target closed/i],
  ['more than one match', /strict mode violation/i],
  ['network error', /net::ERR_/i],
  ['check failed', /AssertionError|ERR_ASSERTION/],
];
