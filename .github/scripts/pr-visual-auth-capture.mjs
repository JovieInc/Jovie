import { BILLING_SUCCESS_CAPTURE_ROUTE } from './pr-visual-capture-billing-success.mjs';
import { ONBOARDING_CHECKOUT_CAPTURE_ROUTE } from './pr-visual-capture-onboarding.mjs';

const COMPONENT_CHECKER_PREFIX = '/exp/component-checker?id=';
export const COMPONENT_CHECKER_CAPTURE_ROUTE = `${COMPONENT_CHECKER_PREFIX}marketing-hero`;

const OPERATOR_PAGE = /^\/app\/ov(?:[/?]|$)/u;

export function captureFixturePersona(route) {
  if (route.startsWith(COMPONENT_CHECKER_PREFIX) || OPERATOR_PAGE.test(route))
    return 'admin';
  return route.startsWith('/app/') ||
    route === BILLING_SUCCESS_CAPTURE_ROUTE ||
    route === ONBOARDING_CHECKOUT_CAPTURE_ROUTE
    ? 'creator-ready'
    : null;
}

export const AUTH_CAPTURE_ROUTES = [
  ['apps/web/lib/sections/registry.ts', COMPONENT_CHECKER_CAPTURE_ROUTE],
  ['apps/web/lib/sections/variants/hero.tsx', COMPONENT_CHECKER_CAPTURE_ROUTE],
  [
    'apps/web/lib/sections/variants/faq.tsx',
    `${COMPONENT_CHECKER_PREFIX}faq-section-default`,
  ],
  [
    'apps/web/lib/sections/variants/feature-card.tsx',
    `${COMPONENT_CHECKER_PREFIX}feature-card-grid-3up`,
  ],
  [
    'apps/web/lib/sections/variants/testimonial.tsx',
    `${COMPONENT_CHECKER_PREFIX}testimonial-card-3up`,
  ],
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
  if (route.startsWith(COMPONENT_CHECKER_PREFIX)) {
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
