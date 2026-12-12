const WAITLIST_ROUTES = ['/waitlist', '/waitlist/invite'];

/** Files that render or define the public `/waitlist` entry surface. */
export const WAITLIST_PUBLIC_ENTRY_CAPTURE_FILES = new Set([
  'apps/web/app/waitlist/page.tsx',
  'apps/web/components/features/waitlist/WaitlistPublicLanding.tsx',
  'apps/web/components/features/waitlist/WaitlistPublicLanding.stories.tsx',
]);

/** @type {Array<[Set<string>, string]>} */
export const WAITLIST_CAPTURE_ROUTES = WAITLIST_ROUTES.map(route =>
  route === '/waitlist'
    ? [WAITLIST_PUBLIC_ENTRY_CAPTURE_FILES, route]
    : [new Set([`apps/web/app${route}/page.tsx`]), route]
);

export async function assertWaitlistCapture(page, route, baseUrl, assertion) {
  if (!WAITLIST_ROUTES.includes(route)) return;

  const destination = new URL('/claim?plan=pro', baseUrl).href;
  if (page.url() !== destination) {
    throw new Error(`Waitlist entry did not redirect to ${destination}.`);
  }

  await page.getByTestId('claim-page').waitFor({ state: 'visible' });
  assertion.expectedOutcome =
    'The public waitlist URL redirects to Pro claim and renders the claim page.';
}
