/**
 * Playwright Configuration – Product Screenshots
 *
 * Generates high-resolution marketing screenshots from a running app instance.
 * Uses a wide viewport at 2x device scale for retina-quality output.
 *
 * Usage:
 *   pnpm --filter web screenshots
 *   pnpm --filter web screenshots:capture
 */

import { defineConfig, devices } from '@playwright/test';
import {
  syntheticTrafficHeaders,
  vercelAutomationHeaders,
} from './tests/e2e/utils/vercel-automation-headers';

const vercelAutomation = vercelAutomationHeaders();

// Pin Doppler scope explicitly so worktrees never inherit whichever scope
// happens to be active in the parent shell. See .claude/rules/environment.md.
const webServerCommand = process.env.DATABASE_URL
  ? 'pnpm run dev:local'
  : 'doppler run --project jovie-web --config dev -- pnpm run dev:local';
const baseURL = process.env.BASE_URL || 'http://localhost:3100';
const managedWebServerUrl = new URL(baseURL);
if (!managedWebServerUrl.port) {
  managedWebServerUrl.port = '3100';
}
const managedWebServerPort = managedWebServerUrl.port;

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/product-screenshots',
  globalSetup: './tests/product-screenshots/global-setup.ts',
  testMatch: [
    '**/catalog.spec.ts',
    '**/marketing-routes.spec.ts',
    '**/route-dom-certification.spec.ts',
    '**/public-profile-screen-proof.spec.ts',
    '**/artists-screen-proof.spec.ts',
    '**/hud-isolated-screen-proof.spec.ts',
    '**/smartlink-release-screen-proof.spec.ts',
    '**/smartlink-track-screen-proof.spec.ts',
    '**/tasks-screen-proof.spec.ts',
    '**/contacts-screen-proof.spec.ts',
    '**/onboarding-checkout-screen-proof.spec.ts',
    '**/public-screens-proof.spec.ts',
    '**/public-export-serving.spec.ts',
  ],
  fullyParallel: false, // Run sequentially for deterministic screenshots
  forbidOnly: true,
  retries: 1, // One retry in case of flaky image loads
  workers: 1,
  // Playwright empties outputDir at the start of every invocation. Screen
  // proofs live under test-results/screen-browser-proof-*, so this directory
  // has to stay a sibling. Using test-results itself deleted the
  // marketing-solutions and public-profile-about bundles when the checkout
  // producer ran before their uploads.
  outputDir: 'test-results/playwright-output',
  reporter: [['line']],

  timeout: 120_000,
  expect: { timeout: 20_000 },

  use: {
    baseURL,
    trace: 'off',
    video: 'off',
    navigationTimeout: 90_000,
    actionTimeout: 30_000,
    extraHTTPHeaders: {
      ...vercelAutomation.headers,
      ...syntheticTrafficHeaders(baseURL),
    },
  },

  projects: [
    {
      name: 'screenshots',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        // Force a clean, consistent appearance
        colorScheme: 'dark',
      },
    },
  ],

  // Start the dev server if not running against an external URL
  ...(process.env.BASE_URL
    ? {}
    : {
        webServer: {
          command: webServerCommand,
          env: {
            NODE_ENV: 'test',
            PORT: managedWebServerPort,
            NEXT_DISABLE_TOOLBAR: '1',
            // Enable E2E mode so server-side gating disables Intercom,
            // structured data scripts, and other non-screenshot UI.
            NEXT_PUBLIC_E2E_MODE: '1',
            // Disable Clerk proxy for screenshots — Clerk JS loads from its own
            // CDN instead of proxying through localhost (which requires HTTPS).
            NEXT_PUBLIC_AUTH_PROXY_DISABLED: '1',
          },
          url: managedWebServerUrl.origin,
          // Default to fresh server so NEXT_PUBLIC_AUTH_PROXY_DISABLED is always
          // applied. A pre-running server won't have this flag, causing silent
          // Clerk JS loading failures. Opt in with REUSE_EXISTING_SERVER=1.
          reuseExistingServer: process.env.REUSE_EXISTING_SERVER === '1',
          timeout: 300_000,
          stdout: 'pipe',
          stderr: 'pipe',
        },
      }),
});
