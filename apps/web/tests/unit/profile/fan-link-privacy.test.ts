import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import {
  currentFanLink,
  forgetFanLink,
  installFanLinkCapture,
} from '@/lib/notifications/fan-link-fragment';

it('keeps same-document confirmation fragments out of browser breadcrumbs', async () => {
  const require = createRequire(import.meta.url);
  const sdk: typeof import('@sentry/nextjs') = createRequire(
    require.resolve('@sentry/nextjs')
  )('@sentry/browser');
  history.replaceState({ preserved: true }, '', '/artist');
  installFanLinkCapture();
  const envelopes: unknown[] = [];
  const client = sdk.init({
    dsn: 'https://public@example.com/1',
    defaultIntegrations: false,
    integrations: [sdk.breadcrumbsIntegration({ history: true })],
    transport: () => ({
      send: async (envelope: unknown) => {
        envelopes.push(envelope);
        return { statusCode: 200 };
      },
      flush: async () => true,
    }),
  });
  if (!client) throw new Error('Missing browser client');
  try {
    const changed = new Promise<void>(resolve => {
      window.addEventListener('hashchange', () => resolve(), { once: true });
    });
    window.location.hash = 'confirm-updates=unused-fixture';
    await changed;
    expect(currentFanLink()).toBe('unused-fixture');
    expect(location.hash).toBe('');
    sdk.captureMessage('navigation probe');
    await client.flush(2000);
    const serialized = JSON.stringify(envelopes);
    expect(serialized).toContain('navigation probe');
    expect(serialized).toContain('"category":"navigation"');
    expect(serialized).not.toContain('unused-fixture');
  } finally {
    await client.close(2000);
    sdk.getCurrentScope().setClient(undefined);
    forgetFanLink();
  }
});
