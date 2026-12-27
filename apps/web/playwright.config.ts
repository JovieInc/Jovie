import path from 'node:path';
import {
  defineConfig,
  devices,
  type ReporterDescription,
} from '@playwright/test';
import { worktreeMetadata } from './scripts/playwright-worktree';
import {
  resolveE2eDefaultRetries,
  resolveE2eFullMatrixRetries,
} from './tests/e2e/utils/e2e-retry-budget';
import {
  E2E_DEFAULT_GEO_HEADERS,
  syntheticTrafficHeaders,
  vercelAutomationHeaders,
} from './tests/e2e/utils/vercel-automation-headers';
import { resolveWebServerWarmupProfile } from './tests/e2e/utils/warmup-profile';

const vercelAutomation = vercelAutomationHeaders();

// Smoke test optimization: faster timeouts for quick feedback
const isSmokeOnly = process.env.SMOKE_ONLY === '1';
const isCI = !!process.env.CI;
const isFullMatrix = process.env.E2E_FULL_MATRIX === '1';
const includeMobileMatrix =
  process.env.E2E_MOBILE_MATRIX === '1' || isFullMatrix;
const shouldSkipManagedWebServer = process.env.E2E_SKIP_WEB_SERVER === '1';
const usesManagedWebServer =
  !shouldSkipManagedWebServer && !(isCI && process.env.BASE_URL);
// The managed web server always runs with theme switching on (see webServer.env
// below), but Playwright only forwards that env to the spawned server, not to
// this config process or the workers it forks. Test files that import
// isThemeRoute() need to see the same value the server was built with, or the
// light-mode axe pass silently skips every route (Seer 17142845/0).
const themeSwitchingForTests = usesManagedWebServer
  ? '1'
  : process.env.NEXT_PUBLIC_FEATURE_THEME_SWITCHING;
if (themeSwitchingForTests) {
  process.env.NEXT_PUBLIC_FEATURE_THEME_SWITCHING = themeSwitchingForTests;
}
const useTestAuthBypass = process.env.E2E_USE_TEST_AUTH_BYPASS === '1';
const webServerWarmupProfile = resolveWebServerWarmupProfile({ isCI });
const baseURL = process.env.BASE_URL || 'http://localhost:3100';
const managedWebServerUrl = new URL(baseURL);
if (!managedWebServerUrl.port) {
  managedWebServerUrl.port = '3100';
}
const managedWebServerPort = managedWebServerUrl.port;
const sentryE2eEnabled =
  process.env.SENTRY_E2E_REPORTING === '1' &&
  Boolean(process.env.SENTRY_DSN_DEV);
const shouldSerializeLocalBypassRuns = !isCI && useTestAuthBypass;

const videoMode: 'off' | 'retain-on-failure' = isCI
  ? 'off'
  : 'retain-on-failure';

const stableLocalServerCommand =
  process.env.E2E_WEB_SERVER_COMMAND ?? 'pnpm run dev:fast';
// Pin Doppler scope explicitly so worktrees never inherit whichever scope
// happens to be active in the parent shell. See .claude/rules/environment.md.
const webServerCommand = process.env.DATABASE_URL
  ? stableLocalServerCommand
  : `doppler run --project jovie-web --config dev -- ${stableLocalServerCommand}`;

// CI retries come from the quarantine ledger's retryBudget.e2eDefaultRetries
// (apps/web/tests/quarantine.json); smoke and full runs share one budget.
function getRetries(): number {
  const matrixRetries = resolveE2eFullMatrixRetries({ isCI, isFullMatrix });
  if (matrixRetries !== null) return matrixRetries;
  return resolveE2eDefaultRetries({
    isCI,
    ledgerPath: path.join(__dirname, 'tests', 'quarantine.json'),
  });
}

function getWorkers(): number | undefined {
  const explicitWorkers = process.env.PLAYWRIGHT_WORKERS;
  if (explicitWorkers) {
    const parsedWorkers = Number.parseInt(explicitWorkers, 10);
    if (Number.isFinite(parsedWorkers) && parsedWorkers > 0) {
      return parsedWorkers;
    }
  }

  if (shouldSerializeLocalBypassRuns) {
    return 1;
  }

  if (!isCI) return undefined;
  return isSmokeOnly ? 8 : 4;
}

const ciReporters: ReporterDescription[] = [
  ['line'],
  // Always emit JSON in CI (including producer-stage lanes). The flakiness
  // report counts Playwright status "flaky" from this file; `--reporter=line`
  // overrides and green-run upload-on-failure both made retries invisible
  // (JOV-12621). Skip only under Vercel automation bypass, where report
  // payloads can carry protection secrets.
  ...(vercelAutomation.active
    ? []
    : ([
        [
          isFullMatrix ? './tests/e2e/reporters/matrix-outcomes.mjs' : 'json',
          {
            // Quarantine (and other second invocations) must set a distinct
            // path or they overwrite the primary suite's flaky status.
            outputFile:
              process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ||
              'test-results/results.json',
          },
        ],
      ] as ReporterDescription[])),
];

// Journey evidence (jovie.journey-evidence/v1) is built from this report; it
// is written outside test-results so the artifact guard never stages it.
if (process.env.JOURNEY_EVIDENCE_REPORT) {
  ciReporters.push([
    'json',
    { outputFile: process.env.JOURNEY_EVIDENCE_REPORT },
  ]);
}

if (sentryE2eEnabled) {
  ciReporters.push(['./tests/e2e/reporters/sentry-ci-reporter.ts']);
}

export default defineConfig({
  metadata: worktreeMetadata(
    managedWebServerUrl.origin,
    Boolean(usesManagedWebServer),
    __dirname
  ),
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  // Nightly, Storybook, the staging docs journey and the inbox delivery
  // proof have dedicated configs.
  testIgnore: [
    '**/nightly/**',
    '**/storybook-*.spec.ts',
    '**/canary-release-documents-journey.spec.ts',
    '**/prod-inbox-delivery.spec.ts',
  ],
  fullyParallel: !shouldSerializeLocalBypassRuns,
  forbidOnly: isCI,
  retries: getRetries(),
  // Smoke tests: more parallelism since tests are faster
  // Increased from 6 to 8 for smoke - tests are I/O-bound, not CPU-bound
  workers: getWorkers(),
  reporter: isCI ? ciReporters : 'html',

  // Global timeout settings
  // Turbopack compilation can take 30+ seconds for dashboard, so smoke tests need more time
  timeout: isSmokeOnly ? 90_000 : 120_000, // 90s for smoke (Turbopack), 120s for full
  expect: {
    timeout: 25_000,
    // Visual regression snapshot settings
    // Baselines are rendered and compared on the same CI image, where two
    // runs of the same page are byte-identical, so the old cross-platform
    // allowance (8% at threshold 0.2) only hid real changes. On dark screens a
    // wrong page differs in few pixels at 0.2: the retired Clerk error card
    // passed as /signin for weeks at 1.7%. At threshold 0.1 the same swap
    // differs in 8% of pixels, four times the 2% allowed here.
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.02,
      threshold: 0.1,
      animations: 'disabled',
    },
    toMatchSnapshot: {
      maxDiffPixelRatio: 0.02,
      threshold: 0.1,
    },
  },

  // Snapshot directory configuration
  snapshotDir: './tests/e2e/__snapshots__',
  snapshotPathTemplate: '{snapshotDir}/{testFilePath}/{arg}{ext}',

  use: {
    baseURL,
    trace: isCI ? 'off' : 'on-first-retry',
    video: videoMode,
    // Turbopack compilation needs longer timeouts even for smoke tests
    navigationTimeout: isSmokeOnly ? 60_000 : 120_000, // 60s for smoke, 120s for full (Turbopack)
    actionTimeout: isSmokeOnly ? 20_000 : 30_000, // Increased for slow page loads
    extraHTTPHeaders: {
      ...vercelAutomation.headers,
      ...syntheticTrafficHeaders(baseURL),
      ...E2E_DEFAULT_GEO_HEADERS,
    },
    // Reuse authenticated session from global setup
    // Tests can override this by not using the storage state fixture
    storageState: 'tests/.auth/user.json',
  },

  projects: [
    {
      name: 'marketing-route-health',
      testMatch: /marketing-(?:route-health|blog-stability)\.spec\.ts/,
      // This gate must exercise the anonymous public surface directly. It
      // intentionally does not depend on the authenticated app setup project.
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'auth-setup',
      testMatch: /auth\.setup\.ts/,
      // Ensure setup project never attempts to read persisted auth from disk.
      // Using an explicit empty state is more reliable than `undefined` across Playwright versions.
      use: { storageState: { cookies: [], origins: [] } },
    },
    {
      name: 'chromium',
      dependencies: ['auth-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    ...(includeMobileMatrix
      ? [
          {
            name: 'mobile-chrome',
            dependencies: ['auth-setup'],
            use: { ...devices['Pixel 5'] },
          },
        ]
      : []),
    // Firefox and WebKit run in nightly full-matrix workflow only
    ...(isFullMatrix
      ? [
          {
            name: 'firefox',
            dependencies: ['auth-setup'],
            use: { ...devices['Desktop Firefox'] },
          },
          {
            name: 'webkit',
            dependencies: ['auth-setup'],
            use: { ...devices['Desktop Safari'] },
          },
        ]
      : []),
  ],

  // Only start web server if not in CI (when BASE_URL is not set)
  ...(!usesManagedWebServer
    ? {}
    : {
        webServer: {
          // Use dev:local to avoid doppler dependency when running locally
          // In CI with ephemeral DB, doppler is configured via environment
          command: webServerCommand,
          env: {
            NODE_ENV: 'test',
            PORT: managedWebServerPort,
            NEXT_PUBLIC_E2E_MODE: '1',
            // Light mode stays under test while production forces dark. Kept
            // in sync with themeSwitchingForTests above so isThemeRoute()
            // agrees in both the server and the test process.
            NEXT_PUBLIC_FEATURE_THEME_SWITCHING: themeSwitchingForTests ?? '1',
            E2E_USE_TEST_AUTH_BYPASS: useTestAuthBypass ? '1' : '0',
            NEXT_DISABLE_TOOLBAR: '1',
            E2E_FAST_ONBOARDING: '1',
            E2E_ALLOW_DEV_CSP: '1',
            E2E_WEB_SERVER_WARMUP: webServerWarmupProfile,
            PUBLIC_NOAUTH_SMOKE: process.env.PUBLIC_NOAUTH_SMOKE || '0',
            ...(useTestAuthBypass
              ? {
                  NEXT_PUBLIC_AUTH_MOCK: '1',
                  NEXT_PUBLIC_AUTH_PROXY_DISABLED: '1',
                }
              : {}),
            NODE_OPTIONS:
              `${process.env.NODE_OPTIONS || ''} --max-old-space-size=8192`.trim(),
          },
          url: managedWebServerUrl.origin,
          reuseExistingServer: !isCI,
          timeout: 300000, // Increased to 300s (5min) for Turbopack cold start
          stdout: 'pipe',
          stderr: 'pipe',
        },
      }),

  // Add global setup to handle React context issues
  globalSetup: require.resolve('./tests/global-setup.ts'),
});
