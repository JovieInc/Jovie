import { test as base } from '@playwright/test';
import { installBrowserNetworkDeny } from '../../../scripts/lib/test-browser-network-deny.mjs';

export * from '@playwright/test';

export const test = base.extend<{ networkDeny: void }>({
  networkDeny: [
    async ({ context }, use, testInfo) => {
      const enabled =
        /^(?:pull_request|pull_request_target|merge_group)$/u.test(
          process.env.GITHUB_EVENT_NAME ?? ''
        );
      if (enabled) await installBrowserNetworkDeny(context, testInfo.file);
      await use();
    },
    { auto: true },
  ],
});
