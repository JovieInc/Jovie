// @vitest-environment node
import { expect, it } from 'vitest';
import { chromiumInstalled } from './helpers/chromium-installed';
import { runFollowupNetworkFixture } from './fixtures/product-crawl-network.mjs';

it.skipIf(!chromiumInstalled())(
  'preserves cache, worker coverage and device identity with scoped admission',
  async () => {
    const result = await runFollowupNetworkFixture();
    expect(result.candidate).toEqual(result.baseline);
    expect(result.cap.admission.blocked).toBe(2);
  },
  60_000
);
