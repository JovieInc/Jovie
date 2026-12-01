// @vitest-environment node
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { runFollowupNetworkFixture } from './fixtures/product-crawl-network.mjs';

// Source Validation aff-unit shards run test:fast before Setup Playwright (main).
const chromiumReady = (() => {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
})();

it.skipIf(!chromiumReady)(
  'preserves cache, worker coverage and device identity with scoped admission',
  async () => {
    const result = await runFollowupNetworkFixture();
    expect(result.candidate).toEqual(result.baseline);
    expect(result.cap.admission.blocked).toBe(2);
  },
  60_000
);
