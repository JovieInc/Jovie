import { createRequire } from 'node:module';
import type { NextConfig } from 'next';
import { beforeAll, describe, expect, it } from 'vitest';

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

let rules: HeaderRule[] = [];

/** For one header key the last matching rule wins, as Next applies them. */
function effectivePolicy(pathname: string): string | undefined {
  let value: string | undefined;
  for (const rule of rules) {
    if (!pathToRegexp(rule.source).test(pathname)) continue;
    for (const header of rule.headers) {
      if (header.key.toLowerCase() === 'permissions-policy')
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

describe('next.config.js Permissions-Policy', () => {
  // The recording studio opens inside the app shell; a camera=() policy there
  // makes getUserMedia fail for every creator.
  it.each(['/app', '/app/chat', '/app/library'])(
    'lets the app shell at %s use its own camera and microphone',
    pathname => {
      const policy = effectivePolicy(pathname);
      expect(policy).toContain('camera=(self)');
      expect(policy).toContain('microphone=(self)');
    }
  );

  it.each(['/', '/tim', '/signin', '/api/health'])(
    'keeps camera and microphone off on %s',
    pathname => {
      const policy = effectivePolicy(pathname);
      expect(policy).toContain('camera=()');
      expect(policy).toContain('microphone=()');
    }
  );
});
