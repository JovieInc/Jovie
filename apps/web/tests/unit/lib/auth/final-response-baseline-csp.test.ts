import { NextRequest, NextResponse } from 'next/server';
import { describe, expect, it } from 'vitest';
import { buildFinalResponse } from '@/lib/auth/final-response';
import type { PathCategory } from '@/lib/routing/proxy-routing';
import { BASELINE_CONTENT_SECURITY_POLICY } from '@/lib/security/csp-baseline';

/**
 * Regression for security audit JOVI-191 F2: routes outside `needsNonce`
 * (public profiles, marketing, smart links) shipped no Content-Security-Policy
 * at all, so user-controlled content had no browser-side mitigation.
 */
function pathCategory(overrides: Partial<PathCategory>): PathCategory {
  return {
    needsNonce: false,
    isProtectedPath: false,
    isAuthPath: false,
    isAuthCallbackPath: false,
    isSensitiveAPI: false,
    publicProfileCandidate: null,
    ...overrides,
  };
}

function build(
  pathname: string,
  pathInfo: PathCategory,
  nonce: string | null
): NextResponse {
  return buildFinalResponse(
    new NextRequest(`https://jov.ie${pathname}`),
    NextResponse.next(),
    pathInfo,
    0,
    null,
    nonce
  );
}

describe('baseline CSP outside the nonce set', () => {
  it.each(['/tim', '/pricing', '/l/abc123'])(
    'sets a baseline CSP on %s',
    pathname => {
      const res = build(
        pathname,
        pathCategory({ publicProfileCandidate: { username: 'tim' } as never }),
        null
      );
      expect(res.headers.get('Content-Security-Policy')).toBe(
        BASELINE_CONTENT_SECURITY_POLICY
      );
    }
  );

  it('keeps the baseline directives the nonce policy also enforces', () => {
    const res = build('/tim', pathCategory({}), null);
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('script-src');
  });

  it('leaves the full nonce policy in charge of needsNonce routes', () => {
    const res = build(
      '/app',
      pathCategory({ needsNonce: true, isProtectedPath: true }),
      'nonce-value'
    );
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("'nonce-nonce-value'");
    expect(csp).toContain('script-src');
  });

  it('never overwrites a CSP another layer already set', () => {
    const res = NextResponse.next();
    res.headers.set('Content-Security-Policy', "default-src 'none'");
    const out = buildFinalResponse(
      new NextRequest('https://jov.ie/tim'),
      res,
      pathCategory({}),
      0,
      null,
      null
    );
    expect(out.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'"
    );
  });
});
