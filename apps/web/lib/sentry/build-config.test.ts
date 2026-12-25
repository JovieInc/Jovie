import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  getSentryBuildConfig,
  resolveSentryEnvironment,
  usableSentryAuthToken,
} from './build-config.mjs';

describe('resolveSentryEnvironment', () => {
  it.each([
    [{}, 'development'],
    [{ NODE_ENV: 'production' }, 'development'],
    [{ NODE_ENV: 'test' }, 'development'],
    [{ NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'development' }, 'development'],
    [{ NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'preview' }, 'vercel-preview'],
    [{ NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'production' }, 'vercel-production'],
    [{ NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'vercel-preview' }, 'vercel-preview'],
    [
      { NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'vercel-production' },
      'vercel-production',
    ],
    [
      {
        NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'preview',
        VERCEL: '1',
        VERCEL_ENV: 'production',
      },
      'vercel-preview',
    ],
    [{ VERCEL: '1', VERCEL_ENV: 'preview' }, 'vercel-preview'],
    [{ VERCEL: '1', VERCEL_ENV: 'production' }, 'vercel-production'],
    [{ VERCEL: '1', VERCEL_ENV: 'development' }, 'development'],
    // Leaked Doppler VERCEL_ENV must not page production (JOV-4382).
    [{ VERCEL_ENV: 'production' }, 'development'],
    [{ VERCEL_ENV: 'preview', VERCEL: '0' }, 'development'],
  ] as const)('tags %j as %s', (env, expected) => {
    expect(resolveSentryEnvironment(env as NodeJS.ProcessEnv)).toBe(expected);
  });
});

describe('source-map upload gate', () => {
  it('does not enable upload without a usable token', () => {
    const redacted = ['[', 'SENSITIVE', ']'].join('');
    for (const token of [undefined, '', '   ', redacted, ` ${redacted}\n`]) {
      expect(usableSentryAuthToken(token)).toBeUndefined();
      expect(
        getSentryBuildConfig(
          { NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production' },
          token
        ).pluginOptions
      ).toBeUndefined();
    }
  });

  it('uploads with the same release ID events use, and only when a token exists', () => {
    const release = 'a'.repeat(40);
    const config = getSentryBuildConfig(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VERCEL_GIT_COMMIT_SHA: release,
        SENTRY_AUTH_TOKEN: 'test-fixture-token',
      },
      'test-fixture-token'
    );
    expect(config.environment).toBe('vercel-production');
    expect(config.release).toBe(release);
    expect(config.pluginOptions?.release).toEqual({ name: release });
    expect(config.pluginOptions?.sourcemaps.deleteSourcemapsAfterUpload).toBe(
      true
    );
  });

  it('drops the runtime module hook only when packages are instrumented at build time', () => {
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
    };
    expect(
      getSentryBuildConfig(env, 'test-fixture-token').turbopackAliases
    ).toEqual({
      '@sentry/server-runtime-injection/register':
        './lib/sentry/no-runtime-injection.mjs',
    });
    expect(getSentryBuildConfig(env, undefined).turbopackAliases).toEqual({});
  });

  it('replaces every export the installed SDK reads from the hook module', async () => {
    const fromNextjs = createRequire(
      realpathSync(resolve('node_modules/@sentry/nextjs/package.json'))
    );
    const fromNode = createRequire(fromNextjs.resolve('@sentry/node'));
    const hook = fromNode('@sentry/server-runtime-injection/register');
    expect(Object.keys(await import('./no-runtime-injection.mjs'))).toEqual(
      Object.keys(hook)
    );
  });

  it('leaves local development upload disabled even with a token', () => {
    expect(
      getSentryBuildConfig({ NODE_ENV: 'development' }, 'test-fixture-token')
        .pluginOptions
    ).toBeUndefined();
  });
});
