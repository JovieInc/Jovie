/**
 * Playwright Configuration – Interaction feel gate
 *
 * Measures whole interaction flows (typing, scrolling, palette, sidebar) on an
 * app that is already running; the PR lane serves the exact head build on
 * :3100. See tests/feel/interaction-feel.spec.ts.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/feel',
  testMatch: ['**/interaction-feel.spec.ts'],
  fullyParallel: false,
  forbidOnly: true,
  // A retry would hide the jank this gate exists to catch; noise is handled
  // by the median of several fresh loads and the ratchet tolerance.
  retries: 0,
  workers: 1,
  outputDir: 'test-results/feel-playwright-output',
  reporter: [['line']],
  timeout: 240_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3100',
    trace: 'off',
    video: 'off',
    navigationTimeout: 60_000,
    actionTimeout: 20_000,
  },
  projects: [{ name: 'feel', use: { ...devices['Desktop Chrome'] } }],
});
