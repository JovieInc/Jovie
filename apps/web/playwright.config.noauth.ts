import { defineConfig, devices } from '@playwright/test';
import { worktreeMetadata } from './scripts/playwright-worktree';
import { resolveWebServerWarmupProfile } from './tests/e2e/utils/warmup-profile';

const isCI = !!process.env.CI;

/**
 * Playwright configuration for tests that don't require authentication
 * This config bypasses Clerk authentication for faster test execution
 */
const stableLocalServerCommand =
  process.env.E2E_WEB_SERVER_COMMAND ?? 'pnpm run dev:fast';
const webServerWarmupProfile = resolveWebServerWarmupProfile();
// Pin Doppler scope explicitly so worktrees never inherit whichever scope
// happens to be active in the parent shell. See .claude/rules/environment.md.
const webServerCommand = process.env.DATABASE_URL
  ? stableLocalServerCommand
  : `doppler run --project jovie-web --config dev -- ${stableLocalServerCommand}`;
const baseURL = process.env.BASE_URL || 'http://localhost:3100';
const managedWebServerUrl = new URL(baseURL);
if (!managedWebServerUrl.port) {
  managedWebServerUrl.port = '3100';
}
const managedWebServerPort = managedWebServerUrl.port;

process.env.PUBLIC_NOAUTH_SMOKE = '1';
const shouldSkipManagedWebServer = process.env.E2E_SKIP_WEB_SERVER === '1';

export default defineConfig({
  metadata: worktreeMetadata(
    managedWebServerUrl.origin,
    Boolean(!shouldSkipManagedWebServer && !(isCI && process.env.BASE_URL)),
    __dirname
  ),
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/e2e',
  testIgnore: ['**/*.live.spec.ts'],
  // Only collect Playwright specs. tests/e2e/utils contains node:test suites
  // (*.test.mjs) that named-import TypeScript sources and break discovery.
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  timeout: 120_000,
  expect: { timeout: 25_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: isCI ? 'line' : 'html',
  use: {
    serviceWorkers: /^(?:pull_request|pull_request_target|merge_group)$/u.test(
      process.env.GITHUB_EVENT_NAME ?? ''
    )
      ? 'block'
      : 'allow',
    baseURL,
    trace: isCI ? 'off' : 'on-first-retry',
    video: isCI ? 'off' : 'retain-on-failure',
    // Keep public contexts genuinely signed out. Tests that exercise protected
    // routes establish their own deterministic session with
    // setTestAuthBypassSession; a global bypass header makes auth entry routes
    // redirect to /app, whose cookie gate then redirects back to /signin.
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  // Only start web server if not in CI
  ...(shouldSkipManagedWebServer || (process.env.CI && process.env.BASE_URL)
    ? {}
    : {
        webServer: {
          command: webServerCommand,
          url: managedWebServerUrl.origin,
          reuseExistingServer: !process.env.CI,
          timeout: 300000,
          stdout: 'pipe',
          stderr: 'pipe',
          env: {
            NODE_ENV: 'test',
            PORT: managedWebServerPort,
            NEXT_PUBLIC_E2E_MODE: '1',
            PUBLIC_NOAUTH_SMOKE: '1',
            NEXT_PUBLIC_AUTH_MOCK: '1',
            NEXT_PUBLIC_AUTH_PROXY_DISABLED: '1',
            NEXT_DISABLE_TOOLBAR: '1',
            E2E_WEB_SERVER_WARMUP: webServerWarmupProfile,
            E2E_FAST_ONBOARDING: '1',
            NODE_OPTIONS:
              `${process.env.NODE_OPTIONS || ''} --max-old-space-size=12288`.trim(),
          },
        },
      }),
  globalSetup: require.resolve('./tests/global-setup.ts'),
});
