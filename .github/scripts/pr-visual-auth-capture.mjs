import { BILLING_SUCCESS_CAPTURE_ROUTE } from './pr-visual-capture-billing-success.mjs';
import { ONBOARDING_CHECKOUT_CAPTURE_ROUTE } from './pr-visual-capture-onboarding.mjs';

export const COMPONENT_CHECKER_CAPTURE_ROUTE =
  '/exp/component-checker?id=marketing-hero';

export function captureFixturePersona(route) {
  if (route === COMPONENT_CHECKER_CAPTURE_ROUTE) return 'admin';
  return route.startsWith('/app/') ||
    route === BILLING_SUCCESS_CAPTURE_ROUTE ||
    route === ONBOARDING_CHECKOUT_CAPTURE_ROUTE
    ? 'creator-ready'
    : null;
}

export const AUTH_CAPTURE_ROUTES = [
  ['apps/web/lib/sections/registry.ts', COMPONENT_CHECKER_CAPTURE_ROUTE],
  ['apps/web/app/(auth)/auth/native-return/page.tsx', '/auth/native-return'],
  ['apps/web/app/(auth)/auth/ios/complete/page.tsx', '/auth/native-return'],
  [
    'apps/web/app/(auth)/identity/IdentityPageClient.tsx',
    '/identity?client_id=logyourbody-web',
  ],
  [
    'apps/web/app/(auth)/identity/page.tsx',
    '/identity?client_id=logyourbody-web',
  ],
  ['apps/web/app/auth-return/page.tsx', '/auth-return'],
  ['apps/web/app/mobile-auth-return/page.tsx', '/mobile-auth-return'],
  ['apps/web/lib/auth/constants.ts', '/signin'],
].map(
  ([file, route]) =>
    /** @type {[Set<string>, string]} */ ([new Set([file]), route])
);
const HEADINGS = {
  '/auth/native-return': 'Return to Jovie',
  '/identity?client_id=logyourbody-web': 'Continue to LogYourBody',
  '/auth-return': 'Return to Jovie',
  '/mobile-auth-return': 'Start Again In The App',
};
export async function assertAuthCapture(page, route, timeout, actions, result) {
  if (route === COMPONENT_CHECKER_CAPTURE_ROUTE) {
    actions.push('assert-component-checker-preview');
    await page
      .getByTestId('component-checker-canvas')
      .waitFor({ state: 'visible', timeout });
    return;
  }
  if (!Object.hasOwn(HEADINGS, route)) return;
  actions.push('assert-auth-surface');
  await page
    .getByRole('heading', { name: HEADINGS[route], exact: true })
    .waitFor({ state: 'visible', timeout });
  result.assertion.expectedOutcome = `The ${route} auth surface renders its expected heading.`;
}
