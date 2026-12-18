// Security paths that emit no markup.
//
// Request-integrity helpers: the cross-site gate returns a boolean or a 403
// and the edge proxy answers requests (pass-through, redirect, reject); the
// behaviour is proven by apps/web/tests/unit/lib/security/csrf.test.ts and
// apps/web/tests/integration/middleware-proxy.test.ts against the real proxy
// export, so a homepage capture cannot certify it.
export const SECURITY_REQUEST_INTEGRITY_FILES = [
  'apps/web/lib/security/csrf.ts',
  'apps/web/proxy.ts',
];

// Security header builders (JOVI-191). Split from
// pr-visual-non-rendering-files.mjs to keep concurrent additions and the
// size-500 guard apart.
export const SECURITY_HEADER_FILES = [
  // CSP builders emit header strings and no markup; the CSP unit suites prove
  // the directive values, and a screenshot of any page cannot.
  'apps/web/lib/security/content-security-policy.ts',
  'apps/web/lib/security/csp-baseline.ts',
  'apps/web/lib/security/vercel-toolbar.ts',
  'apps/web/lib/security/csp-reporting.ts',
];
