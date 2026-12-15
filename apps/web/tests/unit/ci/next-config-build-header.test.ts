import { createRequire } from 'node:module';
import type { NextConfig } from 'next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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

const SHA = 'a'.repeat(40);
let nextConfig: NextConfig;

beforeAll(async () => {
  const nextConfigModule = await import('../../../next.config.js');
  nextConfig = nextConfigModule.default ?? nextConfigModule;
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

async function buildHeaderFor(pathname: string): Promise<string | undefined> {
  if (!nextConfig.headers)
    throw new Error('next.config.js must define headers()');
  const rules: HeaderRule[] = await nextConfig.headers();
  let value: string | undefined;
  for (const rule of rules) {
    if (!pathToRegexp(rule.source).test(pathname)) continue;
    for (const header of rule.headers) {
      if (header.key.toLowerCase() === 'x-jovie-build') value = header.value;
    }
  }
  return value;
}

// JOV-17313: the desktop app learns about a new deploy from this header on
// responses it already makes, instead of polling build-info every minute.
describe('next.config.js X-Jovie-Build', () => {
  it.each(['/app/chat', '/api/chat', '/api/health/build-info', '/'])(
    'stamps the full deployed commit on %s',
    async pathname => {
      vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', '');
      vi.stubEnv('VERCEL_GIT_COMMIT_SHA', SHA);
      expect(await buildHeaderFor(pathname)).toBe(SHA);
    }
  );

  it('prefers the build-time commit, as build-info does', async () => {
    const buildSha = 'b'.repeat(40);
    vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', buildSha);
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', SHA);
    expect(await buildHeaderFor('/api/chat')).toBe(buildSha);
  });

  it('sends no header without a full 40-hex commit', async () => {
    vi.stubEnv('NEXT_PUBLIC_BUILD_SHA', 'abc1234');
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('GITHUB_SHA', '');
    expect(await buildHeaderFor('/api/chat')).toBeUndefined();
  });
});
