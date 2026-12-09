import { defineConfig, devices } from '@playwright/test';

if (process.env.LIBRARY_SEARCH_PERFORMANCE !== '1') {
  throw new Error(
    'Set LIBRARY_SEARCH_PERFORMANCE=1 to run the Library ratchet'
  );
}

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/library-search-performance-ratchet.bench.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 900_000,
  reporter: [['list', { printSteps: true }]],
  outputDir: 'test-results/library-search-performance',
  projects: [
    {
      name: 'library-search-performance',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        headless: true,
        trace: 'off',
        video: 'off',
        screenshot: 'off',
      },
    },
  ],
});
