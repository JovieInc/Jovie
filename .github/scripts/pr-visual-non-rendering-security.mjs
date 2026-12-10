// Request-integrity security helpers. The cross-site gate throws or returns a
// boolean before any markup exists; its behaviour is proven by
// apps/web/tests/unit/lib/security/csrf.test.ts and
// apps/web/tests/integration/middleware-proxy.test.ts against the real proxy
// export, so a homepage capture cannot certify it.
export const SECURITY_REQUEST_INTEGRITY_FILES = [
  'apps/web/lib/security/csrf.ts',
  // The edge proxy answers requests (pass-through, redirect, 403). It renders
  // nothing; its routing and the cross-site gate are covered by
  // tests/integration/middleware-proxy.test.ts.
  'apps/web/proxy.ts',
];
