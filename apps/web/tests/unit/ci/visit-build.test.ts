import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { createNextConfigTestRequire } from './next-config-test-require';

function loadNextConfigForTracingTest(
  vercelEnv: string,
  env: Record<string, string>
) {
  const configDirectory = resolve(__dirname, '../../..');
  const configModule = {
    exports: () => ({ env: {} as Record<string, string> }),
  };
  runInNewContext(
    readFileSync(resolve(configDirectory, 'next.config.js'), 'utf8'),
    {
      __dirname: configDirectory,
      module: configModule,
      exports: configModule.exports,
      process: { env: { VERCEL_ENV: vercelEnv, ...env } },
      require: createNextConfigTestRequire({
        configDirectory,
        repoRequire: createRequire(import.meta.url),
        identityConfig: config => config,
      }),
    }
  );
  return configModule.exports();
}
it.each([
  ['production', 'false'],
  ['test', 'true'],
] as const)(
  'sets audience visit suppression for a %s build in CI',
  (target, expected) => {
    const release = target === 'production';
    const config = loadNextConfigForTracingTest(release ? 'production' : '', {
      CI: 'true',
      GITHUB_ACTIONS: 'true',
      NODE_ENV: 'production',
      ...(release
        ? {
            NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'production',
            NEXT_PUBLIC_BUILD_SHA: 'a'.repeat(40),
            VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40),
          }
        : {}),
    });
    expect(config.env.NEXT_PUBLIC_TEST_BUILD ?? config.env.NEXT_PUBLIC_CI).toBe(
      expected
    );
    expect(config.env.NEXT_PUBLIC_CI).toBe('true');
  }
);
