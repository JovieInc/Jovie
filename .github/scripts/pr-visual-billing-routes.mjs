import {
  BILLING_SUCCESS_CAPTURE_FILES,
  BILLING_SUCCESS_CAPTURE_ROUTE,
} from './pr-visual-capture-billing-success.mjs';

/** @type {Array<[Set<string>, string | string[]]>} */
export const BILLING_CAPTURE_ROUTES = [
  [BILLING_SUCCESS_CAPTURE_FILES, BILLING_SUCCESS_CAPTURE_ROUTE],
  [
    // The homepage offer line and pricing page both render registered offer claims.
    new Set([
      'apps/web/lib/billing/offer-truth.ts',
      'apps/web/lib/billing/offer/claims.ts',
    ]),
    ['/', '/pricing'],
  ],
  [
    // The public pricing cards and comparison table render these feature names.
    new Set([
      'apps/web/lib/billing/offer-truth.ts',
      'apps/web/lib/billing/public-pricing-features.ts',
      'apps/web/lib/entitlements/registry.ts',
    ]),
    '/pricing',
  ],
];
