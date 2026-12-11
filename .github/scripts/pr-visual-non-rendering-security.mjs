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
