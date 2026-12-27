import type { NextRequest } from 'next/server';
import {
  COOKIE_BANNER_REQUIRED_COOKIE,
  isCookieBannerRequired,
} from '@/lib/cookies/consent-regions';
import {
  CONSENT_COOKIE_NAME,
  hasServerMarketingConsent,
  parseConsentCookieValue,
  TRACKING_CONSENT_COOKIE_NAME,
} from '@/lib/cookies/consent-state';

export function permitsAudienceTracking(
  request: Pick<NextRequest, 'cookies' | 'headers'>
) {
  const requestCountry =
    request.headers.get('x-vercel-ip-country') ??
    request.headers.get('cf-ipcountry') ??
    undefined;
  const geoRegion =
    request.headers.get('x-vercel-ip-country-region') ?? undefined;

  // Determine marketing consent from jv_cc cookie, region and Sec-GPC.
  const requiresCookieConsent =
    request.cookies?.get(COOKIE_BANNER_REQUIRED_COOKIE)?.value === '1' ||
    isCookieBannerRequired(requestCountry ?? null, geoRegion ?? null);
  return hasServerMarketingConsent({
    consent: parseConsentCookieValue(
      request.cookies?.get(CONSENT_COOKIE_NAME)?.value
    ),
    requiresCookieConsent,
    secGpc: request.headers.get('sec-gpc'),
    trackingConsent: request.cookies?.get(TRACKING_CONSENT_COOKIE_NAME)?.value,
  });
}
