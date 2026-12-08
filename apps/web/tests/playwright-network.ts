import { test as base } from '@playwright/test';
import {
  hostAllowed,
  networkError,
} from '../../../scripts/lib/test-network-policy.mjs';

export * from '@playwright/test';

export const test = base.extend<{ networkDeny: void }>({
  networkDeny: [
    async ({ context }, use, testInfo) => {
      const enabled =
        /^(?:pull_request|pull_request_target|merge_group)$/u.test(
          process.env.GITHUB_EVENT_NAME ?? ''
        );
      if (enabled) {
        await context.route('**/*', async route => {
          const host = new URL(route.request().url()).hostname;
          if (hostAllowed(host, 'T1')) return route.fallback();
          console.error(networkError(host, testInfo.file).message);
          return route.abort('blockedbyclient');
        });
      }
      await use();
    },
    { auto: true },
  ],
});
