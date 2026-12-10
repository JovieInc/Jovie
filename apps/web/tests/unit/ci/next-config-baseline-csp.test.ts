import { createRequire } from 'node:module';
import type { NextConfig } from 'next';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Regression for the missing-CSP gap (security audit JOVI-191 F2): routes the
 * proxy does not cover with a nonce policy must still carry a baseline CSP.
 */
interface HeaderRule {
  readonly source: string;
  readonly headers: ReadonlyArray<{
    readonly key: string;
    readonly value: string;
  }>;
}

const require = createRequire(import.meta.url);
const { pathToRegexp } = require('next/dist/compiled/path-to-regexp') as {
  pathToRegexp: (source: string) => RegExp;
};

const BASELINE = "base-uri 'self'; object-src 'none'; frame-ancestors 'none'";

let rules: HeaderRule[] = [];

function effectiveCsp(pathname: string): string | undefined {
  let value: string | undefined;
  for (const rule of rules) {
    if (!pathToRegexp(rule.source).test(pathname)) continue;
    for (const header of rule.headers) {
      if (header.key.toLowerCase() === 'content-security-policy')
        value = header.value;
    }
  }
  return value;
}

beforeAll(async () => {
  const nextConfigModule = await import('../../../next.config.js');
  const nextConfig: NextConfig = nextConfigModule.default ?? nextConfigModule;
  if (!nextConfig.headers)
    throw new Error('next.config.js must define headers()');
  rules = await nextConfig.headers();
}, 60_000);

describe('baseline CSP on every route', () => {
  it.each(['/', '/tim', '/pricing', '/l/abc123', '/app', '/api/x'])(
    'serves the baseline CSP on %s',
    pathname => {
      expect(effectiveCsp(pathname)).toBe(BASELINE);
    }
  );

  it('matches the shared constant so the two definitions cannot drift', async () => {
    const { BASELINE_CONTENT_SECURITY_POLICY } = await import(
      '@/lib/security/headers'
    );
    expect(BASELINE_CONTENT_SECURITY_POLICY.value).toBe(BASELINE);
    expect(rules[0]?.headers.map(h => h.value)).toContain(
      BASELINE_CONTENT_SECURITY_POLICY.value
    );
  });
});
