import { defineConfig, devices, webkit } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4178';
export default defineConfig({
  testDir: '..',
  testMatch: 'signup-no-dead-ends.spec.ts',
  // Playwright otherwise fetches the PR base with --depth=1 for report
  // metadata, breaking merge-base checks later in this shared job.
  captureGitInfo: { commit: false, diff: false },
  forbidOnly: true,
  fullyParallel: true,
  retries: 0,
  reporter: [['line'], ['./required.ts']],
  workers: 2,
  webServer: {
    command: 'node tests/e2e/signup/build.mjs',
    cwd: __dirname + '/../../..',
    url: baseURL,
  },
  use: {
    baseURL,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    serviceWorkers: 'block',
    actionTimeout: 3000,
    navigationTimeout: 3000,
  },
  expect: { timeout: 3000 },
  projects: [
    {
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'phone',
      use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'instagram',
      use: {
        ...devices['iPhone 13'],
        userAgent: devices['iPhone 13'].userAgent + ' Instagram 360.0.0.0.0',
        browserName: 'webkit',
        launchOptions: { executablePath: webkit.executablePath() },
        // WebKit + in-app UA needs longer scroll/click budgets (JOV-18684).
        actionTimeout: 15_000,
        navigationTimeout: 15_000,
      },
      expect: { timeout: 10_000 },
    },
  ],
});
