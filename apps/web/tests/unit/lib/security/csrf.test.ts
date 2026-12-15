import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CSRF_ORIGIN_EXEMPT_PATHS,
  isCrossSiteUnsafeRequest,
  isCsrfOriginExemptPath,
  isSameOriginApiRequest,
  normalizeOrigin,
  shouldAttachCsrfHeader,
} from '@/lib/security/csrf';

const APP_ORIGIN = 'https://jov.ie';

function ctx(
  overrides: Partial<Parameters<typeof isCrossSiteUnsafeRequest>[0]>
) {
  return {
    method: 'POST',
    pathname: '/api/account/email',
    hasSessionCookie: true,
    origin: APP_ORIGIN,
    secFetchSite: 'same-origin',
    requestOrigin: APP_ORIGIN,
    ...overrides,
  };
}

describe('csrf helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('recognizes same-origin API requests', () => {
    const origin = globalThis.location?.origin;

    expect(typeof origin).toBe('string');
    expect(isSameOriginApiRequest('/api/stripe/checkout')).toBe(true);
    expect(shouldAttachCsrfHeader('/api/stripe/checkout', 'POST')).toBe(true);
  });

  it('fails closed when location origin is missing', () => {
    vi.stubGlobal('location', { origin: undefined } as Location);

    expect(isSameOriginApiRequest('/api/stripe/checkout')).toBe(false);
    expect(shouldAttachCsrfHeader('/api/stripe/checkout', 'POST')).toBe(false);
  });

  it('fails closed when URL parsing throws', () => {
    expect(isSameOriginApiRequest('http://[::1')).toBe(false);
    expect(shouldAttachCsrfHeader('http://[::1', 'POST')).toBe(false);
  });
});

describe('proxy cross-site request gate', () => {
  it('rejects an unsafe cookie-bearing request whose Origin is foreign', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: 'https://evil.example', secFetchSite: null })
      )
    ).toBe(true);
  });

  it('rejects on Sec-Fetch-Site: cross-site even with no Origin header', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: null, secFetchSite: 'cross-site' })
      )
    ).toBe(true);
  });

  it('rejects an opaque Origin (null), which can never be the app', () => {
    expect(
      isCrossSiteUnsafeRequest(ctx({ origin: 'null', secFetchSite: null }))
    ).toBe(true);
  });

  it('rejects an unparseable Origin', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: 'https://[::1', secFetchSite: null })
      )
    ).toBe(true);
  });

  it('skips safe methods, so GET navigation is never blocked', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(
        isCrossSiteUnsafeRequest(
          ctx({ method, origin: 'https://evil.example', secFetchSite: null })
        )
      ).toBe(false);
    }
  });

  it('skips cookie-less callers, so webhooks with a forged Origin pass', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({
          pathname: '/api/stripe/webhook',
          hasSessionCookie: false,
          origin: 'https://stripe.example',
          secFetchSite: 'cross-site',
        })
      )
    ).toBe(false);
  });

  it('allows server-to-server requests with neither Origin nor Sec-Fetch-Site', () => {
    expect(
      isCrossSiteUnsafeRequest(ctx({ origin: null, secFetchSite: null }))
    ).toBe(false);
  });

  it('allows same-origin browser requests, including the same-site label', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: 'https://jov.ie', secFetchSite: 'same-origin' })
      )
    ).toBe(false);
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: 'https://jov.ie', secFetchSite: 'same-site' })
      )
    ).toBe(false);
  });

  it('rejects a foreign sibling subdomain that claims same-site', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({
          origin: 'https://user-content.jov.ie',
          secFetchSite: 'same-site',
        })
      )
    ).toBe(true);
  });

  it('allows a Server Action POST from this origin', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({
          pathname: '/app/profile',
          origin: APP_ORIGIN,
          secFetchSite: 'same-origin',
        })
      )
    ).toBe(false);
  });

  it('rejects a Server Action POST driven from a foreign origin', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({
          pathname: '/app/profile',
          origin: 'https://evil.example',
          secFetchSite: 'same-origin',
        })
      )
    ).toBe(true);
  });

  it('accepts an extra configured app origin', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({
          origin: 'https://preview.example',
          secFetchSite: null,
          requestOrigin: 'https://internal.vercel.example',
          allowedOrigins: ['https://jov.ie', 'https://preview.example'],
        })
      )
    ).toBe(false);
  });

  it('rejects a same-host origin on a different scheme or port', () => {
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: 'http://jov.ie', secFetchSite: null })
      )
    ).toBe(true);
    expect(
      isCrossSiteUnsafeRequest(
        ctx({ origin: 'https://jov.ie:8443', secFetchSite: null })
      )
    ).toBe(true);
  });

  it('normalizes origins with trailing slashes and default ports', () => {
    expect(normalizeOrigin('https://jov.ie/')).toBe('https://jov.ie');
    expect(normalizeOrigin(' https://jov.ie:443 ')).toBe('https://jov.ie');
    expect(normalizeOrigin('')).toBeNull();
    expect(normalizeOrigin(null)).toBeNull();
  });

  it('keeps the exempt list empty or tiny, and matches path prefixes', () => {
    expect(CSRF_ORIGIN_EXEMPT_PATHS.length).toBeLessThanOrEqual(3);
    expect(isCsrfOriginExemptPath('/api/account/email')).toBe(
      CSRF_ORIGIN_EXEMPT_PATHS.some(
        exempt =>
          '/api/account/email'.startsWith(exempt) ||
          '/api/account/email' === exempt
      )
    );
  });
});
