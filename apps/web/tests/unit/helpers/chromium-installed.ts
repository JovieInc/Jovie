import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

/** True when aff-unit shards can exec `playwright test` before Setup Playwright. */
export function chromiumInstalled() {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}
