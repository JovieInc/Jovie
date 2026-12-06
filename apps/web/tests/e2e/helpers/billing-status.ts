import type { Page } from '@playwright/test';

export interface BillingStatus {
  isPro: boolean;
  plan: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

type EnvBag = Readonly<Record<string, string | undefined>>;

/**
 * Bypass header for Playwright APIRequestContext calls against an exact
 * `*.vercel.app` deployment. Browser navigations get `_vercel_jwt` via
 * `primeOriginBoundVercelBypass`; `page.request` does not reliably attach that
 * cookie after the session hops to the public alias (`jov.ie`), so protected
 * deployment URLs answer with Vercel SSO HTML (HTTP 2xx) instead of the app
 * JSON — which is exactly the canary `Unexpected token '<'` failure on
 * `/api/billing/status`.
 */
export function vercelProtectionBypassHeaders(
  environment: EnvBag = process.env
): Record<string, string> {
  const secret = environment.PLAYWRIGHT_VERCEL_BYPASS_SECRET;
  if (!secret) return {};
  return { 'x-vercel-protection-bypass': secret };
}

/**
 * Parse a billing-status HTTP body. Rejects HTML/SSO soft-200s so callers
 * never treat Vercel Authentication pages as a free-tier JSON payload.
 */
export function parseBillingStatusPayload(input: {
  readonly ok: boolean;
  readonly status: number;
  readonly contentType: string;
  readonly text: string;
}): BillingStatus {
  const contentType = input.contentType.toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      `GET /api/billing/status returned non-JSON (${input.contentType || 'missing content-type'}, HTTP ${input.status}): ${input.text.slice(0, 120)}`
    );
  }
  if (!input.ok) {
    throw new Error(
      `GET /api/billing/status returned HTTP ${input.status}: ${input.text.slice(0, 200)}`
    );
  }
  return JSON.parse(input.text) as BillingStatus;
}

/**
 * True when the page has actually navigated to an http(s) URL. A Playwright
 * page that never navigated reports `about:blank`, where a relative in-page
 * fetch has no origin to resolve against and throws
 * `TypeError: Failed to parse URL` (JOV-8805).
 */
export function isNavigatedHttpPage(pageUrl: string): boolean {
  return pageUrl.startsWith('http://') || pageUrl.startsWith('https://');
}

/**
 * Fetch billing status through the browser context's shared cookie jar, which
 * survives page navigation. Pin navigated requests to the authenticated page's
 * origin instead of the configured baseURL (the latter may be a protected
 * deployment while OTP signs the browser into the public alias).
 * Before navigation, use baseURL and its existing automation bypass header.
 */
export async function getBillingStatus(page: Page): Promise<BillingStatus> {
  const pageUrl = page.url();
  const navigated = isNavigatedHttpPage(pageUrl);
  const target = navigated
    ? `${new URL(pageUrl).origin}/api/billing/status`
    : '/api/billing/status';
  const res = await page.request.get(target, {
    headers: {
      Accept: 'application/json',
      ...(!navigated ? vercelProtectionBypassHeaders() : {}),
    },
  });
  return parseBillingStatusPayload({
    ok: res.ok(),
    status: res.status(),
    contentType: res.headers()['content-type'] ?? '',
    text: await res.text(),
  });
}

/**
 * Stripe webhook target for the page's state: a navigated page posts to its
 * own origin (the public alias after OTP); an un-navigated synthetic page has
 * none (`about:blank` parses to origin "null"), so use the relative path,
 * which `page.request` resolves against the test `baseURL` (JOV-8805).
 */
export function stripeWebhookTarget(pageUrl: string): string {
  return isNavigatedHttpPage(pageUrl)
    ? `${new URL(pageUrl).origin}/api/stripe/webhooks`
    : '/api/stripe/webhooks';
}
