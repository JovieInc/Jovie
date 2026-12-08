import { afterEach } from 'vitest';
import { commands } from 'vitest/browser';

await commands.installNetworkDeny();
afterEach(async () => {
  await commands.assertNoBlockedNetworkRequests();
});
