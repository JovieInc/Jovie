import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { installBrowserNetworkDeny } from '../../../../scripts/lib/test-browser-network-deny.mjs';

test('browser denies external calls, permits loopback and installed routes', async ({
  page,
  context,
}, testInfo) => {
  // The guard's own scenario must also be safe outside PR/MQ events.
  await installBrowserNetworkDeny(context, testInfo.file);
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<html><body>fixture</body></html>');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as { port: number };
    await page.goto(`http://127.0.0.1:${address.port}`);
    await expect(page.locator('body')).toHaveText('fixture');
    expect(
      await page.evaluate(() =>
        fetch('https://api.stripe.com').then(
          () => true,
          () => false
        )
      )
    ).toBe(false);
    await page.route('https://api.stripe.com/**', route =>
      route.fulfill({
        json: { fixture: true },
        headers: { 'access-control-allow-origin': '*' },
      })
    );
    expect(
      await page.evaluate(() =>
        fetch('https://api.stripe.com/customers').then(response =>
          response.json()
        )
      )
    ).toEqual({ fixture: true });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    );
  }
});
