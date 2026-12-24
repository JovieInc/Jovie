/**
 * Playwright config for dropdown parity eval
 *
 * Points at the existing dev server on port 3000 (no auth required).
 * Run: npx playwright test --config playwright.config.dropdown.ts
 */
import { defineConfig, devices } from '@playwright/test';
import { syntheticTrafficHeaders } from './tests/e2e/utils/vercel-automation-headers';

const isCI = !!process.env.CI;
const baseURL = process.env.BASE_URL ?? 'http://localhost:3001';

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/e2e',
  testMatch: /dropdown-parity\.spec\.ts/,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL,
    extraHTTPHeaders: syntheticTrafficHeaders(baseURL),
    trace: isCI ? 'off' : 'retain-on-failure',
    // No storageState — our test overrides to empty anyway
    storageState: { cookies: [], origins: [] },
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // Reuse the running dev server — do NOT start a new one
  webServer: {
    command: 'echo "Using existing dev server"',
    url: baseURL,
    reuseExistingServer: true,
    timeout: 5_000,
  },
});
