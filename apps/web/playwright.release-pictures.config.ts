import { defineConfig } from '@playwright/test';
import staging from './playwright.config.staging-docs';

// No general suite discovers the manual capture. Never retain sign-in evidence.
export default defineConfig(staging, {
  testMatch: /staging-release-pictures\.capture\.ts$/u,
  timeout: 180_000,
  retries: 0,
  use: {
    storageState: { cookies: [], origins: [] },
    video: 'off',
    screenshot: 'off',
  },
});
