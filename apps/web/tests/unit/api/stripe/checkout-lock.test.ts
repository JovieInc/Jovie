import type Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { redis, capture, sessions, stripe } = vi.hoisted(() => {
  const sessions = new Map<string, Stripe.Checkout.Session>();
  const expire = async (id: string) => {
    const session = sessions.get(id);
    if (session?.status !== 'open') throw new Error('not open');
    session.status = 'expired';
  };
  return {
    redis: vi.fn(),
    capture: vi.fn(),
    sessions,
    stripe: {
      list: vi.fn(async () => ({
        data: [...sessions.values()].filter(s => s.status === 'open'),
      })),
      update: vi.fn(),
      expire: vi.fn(expire),
      retrieve: vi.fn(async (id: string) => sessions.get(id)),
    },
  };
});
vi.mock('@/lib/redis', () => ({ getRedis: redis }));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: capture,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { checkout: { sessions: stripe } },
}));

const options = () => ({});
const down = {
  set: vi.fn(async () => {
    throw new Error('down');
  }),
  del: vi.fn(),
};

/** A second import is a second server: it shares Stripe, not memory. */
async function server() {
  vi.resetModules();
  return (await import('@/lib/stripe/checkout-sessions')).withCheckoutLock;
}

function open(id: string, created: number) {
  const session = {
    id,
    created,
    status: 'open',
    mode: 'subscription',
    metadata: { clerk_user_id: 'buyer' },
  } as unknown as Stripe.Checkout.Session;
  sessions.set(id, session);
  return session;
}
const payable = () =>
  [...sessions.values()].filter(s => s.status === 'open').map(s => s.id);

beforeEach(() => {
  vi.clearAllMocks();
  sessions.clear();
  redis.mockReturnValue(down);
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VERCEL_ENV', 'production');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('sells on the Golden Path server, which has no Redis by design', async () => {
  // What .github/workflows/golden-path.yml gives the server it buys from. The
  // standalone server sets NODE_ENV to production itself.
  vi.stubEnv('VERCEL_ENV', 'development');
  vi.stubEnv('E2E_TEST_MODE', '1');
  vi.stubEnv('REDIS_URL', '');
  redis.mockReturnValue(null);
  const press = await server();
  let running = 0;
  let most = 0;
  const run = () =>
    press('golden', 'buyer', options, async () => {
      most = Math.max(most, ++running);
      await new Promise(resolve => setTimeout(resolve, 10));
      running -= 1;
      return 'session';
    });
  expect(await Promise.all([run(), run()])).toEqual(['session', 'session']);
  expect(most).toBe(1);
  expect(capture).not.toHaveBeenCalled();
});

it('asks Stripe for nothing extra while Redis holds the lock', async () => {
  redis.mockReturnValue({ set: async () => 'OK', del: vi.fn() });
  const press = await server();
  await press('live', 'buyer', options, settle => settle(open('one', 1)));
  expect(stripe.list).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

describe('Redis down on jov.ie', () => {
  it.each([
    ['refuses', () => down],
    ['has no connection', () => null],
  ])('opens checkout and raises an alert when Redis %s', async (_, client) => {
    redis.mockImplementation(client);
    const press = await server();
    const session = open('one', 1);
    await expect(
      press('live', 'buyer', options, settle => settle(session))
    ).resolves.toBe(session);
    expect(payable()).toEqual(['one']);
    expect(capture).toHaveBeenCalledExactlyOnceWith({
      reportingOwner: 'checkout-route',
      stage: 'checkout',
      severity: 'degraded',
      failureCode: 'dependency_unavailable',
      userId: 'buyer',
    });
  });

  it('waits one second for Redis, then opens checkout', async () => {
    vi.useFakeTimers();
    redis.mockReturnValue({
      set: () => new Promise(() => {}),
      del: () => new Promise(() => {}),
    });
    const press = await server();
    const result = press('live', 'buyer', options, async () => 'session');
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe('session');
  });

  it.each([
    [1, 2],
    [2, 2],
  ])(
    'leaves one session to pay when two servers answer at once (%i, %i)',
    async (first, second) => {
      const [one, two] = [await server(), await server()];
      const both = Promise.withResolvers<void>();
      let created = 0;
      const press = (lock: typeof one, id: string, at: number) =>
        lock('live', 'buyer', options, async settle => {
          const session = open(id, at);
          if (++created === 2) both.resolve();
          await both.promise;
          return settle(session);
        });
      const results = await Promise.allSettled([
        press(one, 'one', first),
        press(two, 'two', second),
      ]);
      expect(payable()).toEqual(['two']);
      expect(results.map(result => result.status)).toEqual([
        'rejected',
        'fulfilled',
      ]);
      // The route answers this one with a 503, which the page retries.
      expect(results[0]).toMatchObject({
        reason: { name: 'StripeRetryExhaustedError' },
      });
    }
  );

  it('leaves nothing more to pay when the other session was just paid', async () => {
    open('paid', 1);
    stripe.expire.mockImplementationOnce(async id => {
      sessions.get(id)!.status = 'complete';
      throw new Error('complete');
    });
    const press = await server();
    await expect(
      press('live', 'buyer', options, settle => settle(open('mine', 2)))
    ).rejects.toThrow('complete');
    expect(payable()).toEqual([]);
  });
});
