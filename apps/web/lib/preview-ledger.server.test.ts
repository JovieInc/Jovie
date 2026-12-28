// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { RateLimitConfig } from '@/lib/rate-limit/types';
import {
  derivePassageKey,
  mintPassageToken,
} from '@/lib/synthetic/passage-token';

const hoisted = vi.hoisted(() => ({
  db: null as unknown,
  upstash: vi.fn(),
  env: {
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview' as string | undefined,
    UPSTASH_REDIS_REST_URL: 'https://staging-redis.example.upstash.io',
    UPSTASH_REDIS_REST_TOKEN: 'staging-token',
    CRON_SECRET: 'cron-secret-for-tests-0123456789abcdef',
    AI_GATEWAY_DAILY_HARD_CAP_USD: '1',
    MUSICFETCH_DAILY_HARD_LIMIT: '2',
    MUSICFETCH_MONTHLY_HARD_LIMIT: '100',
  },
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: hoisted.env }));
vi.mock('@/lib/db', () => ({
  get db() {
    return hoisted.db;
  },
}));
// Staging must never reach Upstash again. Building a client is a failure.
vi.mock('@upstash/redis', () => ({
  Redis: class {
    constructor() {
      hoisted.upstash();
    }
  },
}));

const config: RateLimitConfig = {
  name: 'Sign-up',
  limit: 3,
  window: '1 h',
  prefix: 'test_signup',
  requireRedis: true,
  analytics: false,
  algorithm: 'fixed-window',
  trafficClass: 'internal',
};

/** A fresh copy of the server's modules: a second instance, same database. */
async function instance() {
  vi.resetModules();
  return {
    ledger: await import('./preview-ledger.server'),
    limits: await import('@/lib/rate-limit/rate-limiter'),
    auth: await import('@/lib/auth/rate-limit-storage'),
    passage: await import('@/lib/synthetic/passage-token.server'),
    gateway: await import('@/lib/ai/gateway-spend'),
    music: await import('@/lib/musicfetch/budget-guard'),
  };
}

let client: PGlite;
beforeAll(async () => {
  client = new PGlite();
  hoisted.db = drizzle(client);
  await client.exec(
    'create table ba_verifications(id text primary key, identifier text not null, value text not null, expires_at timestamp not null, created_at timestamp not null default now(), updated_at timestamp not null default now())'
  );
}, 120_000);
beforeEach(async () => {
  await client.exec('delete from ba_verifications');
  hoisted.upstash.mockClear();
});
afterAll(async () => client?.close());

it('lets exactly one of many callers claim a key', async () => {
  const [a, b] = [await instance(), await instance()];
  const claims = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      (i % 2 ? a : b).ledger.claimOnce('token', 60)
    )
  );
  expect(claims.filter(Boolean)).toHaveLength(1);
});

it('never adds past the limit, however many callers race', async () => {
  const { ledger } = await instance();
  const totals = await Promise.all(
    Array.from({ length: 20 }, () => ledger.addWithin('count', 1, 5, 60))
  );
  expect(totals.filter(t => t !== null).sort()).toEqual([1, 2, 3, 4, 5]);
  expect(await ledger.readTotal('count')).toBe(5);
  await ledger.giveBack('count', 1);
  expect(await ledger.addWithin('count', 1, 5, 60)).toBe(5);
  expect(await ledger.addWithin('too-big', 2, 1, 60)).toBeNull();
});

it('holds a mandatory limit across two server instances', async () => {
  const first = (await instance()).limits.createRateLimiter(config);
  const second = (await instance()).limits.createRateLimiter(config);
  const results = [];
  for (const limiter of [first, second, first, second]) {
    results.push(await limiter.limit('203.0.113.7'));
  }
  expect(results.map(r => r.success)).toEqual([true, true, true, false]);
  expect(results.map(r => r.backend)).toEqual(Array(4).fill('postgres'));
  expect(await second.readStatus('203.0.113.7')).toMatchObject({
    available: true,
    remaining: 0,
  });
  expect(await first.refund('203.0.113.7', results[2]!)).toBe(true);
  expect((await second.limit('203.0.113.7')).success).toBe(true);
  expect((await second.limit('198.51.100.1')).success).toBe(true);
});

it('refuses a mandatory limit when the database is unreachable', async () => {
  const limiter = (await instance()).limits.createRateLimiter(config);
  const db = hoisted.db;
  hoisted.db = {
    insert: () => {
      throw new Error('database down');
    },
  };
  try {
    expect(await limiter.limit('x')).toMatchObject({
      success: false,
      unavailable: true,
    });
  } finally {
    hoisted.db = db;
  }
});

it('counts sign-in codes across instances and then refuses', async () => {
  const [a, b] = [await instance(), await instance()];
  const key = '203.0.113.7|/email-otp/send-verification-otp';
  const rule = { window: 60, max: 2 };
  const consume = (server: typeof a) =>
    server.auth.authRateLimitStorage.consume(key, rule);
  expect(await consume(a)).toMatchObject({ allowed: true });
  expect(await consume(b)).toMatchObject({ allowed: true });
  expect(await consume(a)).toMatchObject({ allowed: false });
});

it('accepts a reset token once, also on another instance', async () => {
  const [a, b] = [await instance(), await instance()];
  const token = mintPassageToken(derivePassageKey(hoisted.env.CRON_SECRET), {
    sub: 'browse-ready+synthetic-prodcert-claim@jov.ie',
    scp: 'canary_reset',
    run: '42-1',
  });
  const headers = new Headers({ 'x-jovie-synthetic-passage': token });
  const use = (server: typeof a) =>
    server.passage.resolveSyntheticPassageTokenDetailed(
      headers,
      'canary_reset',
      { consume: true }
    );
  expect((await use(a)).grant).not.toBeNull();
  expect(await use(b)).toEqual({ grant: null, denyCause: 'invalid_token' });
});

it('keeps the daily AI and music spend caps on staging', async () => {
  const [a, b] = [await instance(), await instance()];
  await a.gateway.reserveGatewayInferenceSpend(0.6);
  await b.gateway.reserveGatewayInferenceSpend(0.4);
  await expect(a.gateway.reserveGatewayInferenceSpend(0.01)).rejects.toThrow();
  await a.music.reserveMusicfetchBudget();
  await b.music.reserveMusicfetchBudget();
  await expect(a.music.reserveMusicfetchBudget()).rejects.toThrow('daily');
});

it('proves itself to the walk, stores no address, and never calls Upstash', async () => {
  const { ledger, limits } = await instance();
  await expect(ledger.probePreviewLedger()).resolves.toMatchObject({
    status: 'healthy',
  });
  await limits.createRateLimiter(config).limit('203.0.113.7');
  const { rows } = await client.query('select * from ba_verifications');
  expect(JSON.stringify(rows)).not.toContain('203.0.113.7');
  expect(hoisted.upstash).not.toHaveBeenCalled();
});

it('leaves production on Upstash', async () => {
  const { selectRedisStore } = await import('@/lib/redis-store');
  const decision = selectRedisStore({
    ...hoisted.env,
    VERCEL_ENV: 'production',
  });
  expect(decision).toEqual({ kind: 'upstash', blockProductionUpstash: false });
});
