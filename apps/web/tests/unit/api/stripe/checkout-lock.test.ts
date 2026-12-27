import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const redis = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/redis', () => ({ getRedis: redis.get }));
vi.mock('@/lib/stripe/client', () => ({ stripe: {} }));

import { IdempotencyBackendUnavailableError } from '@/lib/idempotency';
import { withCheckoutLock } from '@/lib/stripe/checkout-sessions';

const options = () => ({});

beforeEach(() => redis.get.mockReset());
afterEach(() => vi.unstubAllEnvs());

function goldenPathServer() {
  // What .github/workflows/golden-path.yml gives the server it buys from. The
  // standalone server sets NODE_ENV to production itself.
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VERCEL_ENV', 'development');
  vi.stubEnv('E2E_TEST_MODE', '1');
  vi.stubEnv('REDIS_URL', '');
}

it('sells on the Golden Path server, which has no Redis by design', async () => {
  goldenPathServer();
  redis.get.mockReturnValue(null);
  await expect(
    withCheckoutLock('golden', options, async () => 'session')
  ).resolves.toBe('session');
});

it('still takes presses one at a time without Redis', async () => {
  goldenPathServer();
  redis.get.mockReturnValue(null);
  let running = 0;
  let most = 0;
  const press = () =>
    withCheckoutLock('golden', options, async () => {
      most = Math.max(most, ++running);
      await new Promise(resolve => setTimeout(resolve, 10));
      running -= 1;
    });
  await Promise.all([press(), press()]);
  expect(most).toBe(1);
});

it.each([
  ['no connection', () => null],
  [
    'an outage',
    () => ({ set: vi.fn().mockRejectedValue(new Error('down')), del: vi.fn() }),
  ],
])('never reads %s on jov.ie as a test server', async (_, connection) => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VERCEL_ENV', 'production');
  // A leaked test switch must not loosen the live lock.
  vi.stubEnv('E2E_TEST_MODE', '1');
  redis.get.mockImplementation(connection);
  const run = vi.fn();
  await expect(withCheckoutLock('live', options, run)).rejects.toBeInstanceOf(
    IdempotencyBackendUnavailableError
  );
  expect(run).not.toHaveBeenCalled();
});
