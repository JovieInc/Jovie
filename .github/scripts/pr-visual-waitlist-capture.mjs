const WAITLIST_ROUTES = ['/waitlist', '/waitlist/invite'];

/** @type {Array<[Set<string>, string]>} */
export const WAITLIST_CAPTURE_ROUTES = WAITLIST_ROUTES.map(route => [
  new Set([`apps/web/app${route}/page.tsx`]),
  route,
]);

export async function assertWaitlistCapture(page, route, baseUrl, assertion) {
  if (!WAITLIST_ROUTES.includes(route)) return;

  const destination = new URL('/start?plan=pro&interval=month', baseUrl).href;
  if (page.url() !== destination) {
    throw new Error(`Waitlist entry did not redirect to ${destination}.`);
  }

  await page.getByTestId('onboarding-chat').waitFor({ state: 'visible' });
  assertion.expectedOutcome =
    'The public waitlist URL redirects to Pro signup and renders the onboarding chat.';
}
