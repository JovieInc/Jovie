import {
  BILLING_SUCCESS_CAPTURE_FILES,
  BILLING_SUCCESS_CAPTURE_ROUTE,
} from './pr-visual-capture-billing-success.mjs';
import { ONBOARDING_CHECKOUT_CAPTURE_ROUTE } from './pr-visual-capture-onboarding.mjs';

/** @type {Array<[Set<string>, string | string[]]>} */
export const BILLING_CAPTURE_ROUTES = [
  [BILLING_SUCCESS_CAPTURE_FILES, BILLING_SUCCESS_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/lib/billing/offer-truth.ts',
      'apps/web/lib/billing/public-pricing-features.ts',
      'apps/web/lib/config/plan-prices.ts',
      'apps/web/lib/entitlements/registry.ts',
    ]),
    ['/pricing', ONBOARDING_CHECKOUT_CAPTURE_ROUTE],
  ],
];
