import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DiscoveryKeyword,
  LeadPipelineSettings,
} from '@/lib/db/schema/leads';

const mocks = vi.hoisted(() => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
  getRedis: vi.fn(),
}));

vi.mock('@sentry/nextjs', () => ({ addBreadcrumb: vi.fn() }));
vi.mock('@/lib/error-tracking', () => ({
  captureError: mocks.captureError,
  captureWarning: mocks.captureWarning,
}));
vi.mock('@/lib/redis', () => ({ getRedis: mocks.getRedis }));
vi.mock('@/lib/db', () => ({
  db: {
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  },
}));

import { runDiscovery } from '@/lib/leads/discovery';
import { searchWeb } from '@/lib/leads/google-cse';

const OUT_OF_SEARCHES = 'Your account has run out of searches.';

function createRedis() {
  const store = new Map<string, { value: unknown; expiresAt: number }>();
  const read = (key: string) => {
    const entry = store.get(key);
    return entry && entry.expiresAt > Date.now() ? entry.value : null;
  };
  return {
    mget: async (...keys: string[]) => keys.map(read),
    set: async (
      key: string,
      value: unknown,
      options: { nx?: boolean; ex?: number; px?: number }
    ) => {
      if (options.nx && read(key) !== null) return null;
      const ttlMs = options.px ?? (options.ex ?? 0) * 1000;
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return 'OK';
    },
    del: async (...keys: string[]) =>
      keys.filter(key => store.delete(key)).length,
  };
}

const settings = {
  id: 1,
  dailyQueryBudget: 100,
  queriesUsedToday: 0,
  lastDiscoveryQueryIndex: 0,
} as LeadPipelineSettings;

const keywords = ['one', 'two', 'three'].map(
  id => ({ id, query: `artist ${id}`, enabled: true }) as DiscoveryKeyword
);

let searchesLeft: number | null;
let searchReply: () => Response;
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  if (new URL(String(input)).pathname === '/account.json') {
    return searchesLeft === null
      ? new Response('unavailable', { status: 503 })
      : Response.json({ total_searches_left: searchesLeft });
  }
  return searchReply();
});

const reject = (error: string, status: number) => () =>
  Response.json({ error }, { status });
const tick = () => runDiscovery(settings, keywords, 'scheduled');
const searchCalls = () =>
  fetchMock.mock.calls.filter(([input]) =>
    String(input).includes('/search.json')
  ).length;
const alerts = () =>
  mocks.captureError.mock.calls.length + mocks.captureWarning.mock.calls.length;

describe('lead search when SerpAPI rejects searches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T09:00:00.000Z'));
    vi.stubEnv('SERPAPI_API_KEY', 'serp-key');
    vi.stubGlobal('fetch', fetchMock);
    const redis = createRedis();
    mocks.getRedis.mockReturnValue(redis);
    searchesLeft = 0;
    searchReply = reject(OUT_OF_SEARCHES, 429);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('alerts once and stops searching until the account has searches again', async () => {
    const first = await tick();
    expect(first.queriesAnswered).toBe(0);
    expect(first.diagnostics).toMatchObject([
      { providerStatus: 'quota_exceeded', error: OUT_OF_SEARCHES },
    ]);
    expect(alerts()).toBe(1);
    expect(mocks.captureError).toHaveBeenCalledWith(
      'SerpAPI error',
      expect.objectContaining({ message: OUT_OF_SEARCHES }),
      expect.objectContaining({ route: 'leads/web-search' })
    );

    vi.setSystemTime(new Date('2026-12-22T09:30:00.000Z'));
    const paused = await tick();
    expect(paused.queriesUsed).toBe(0);
    expect(paused.cost.estimatedQueryUsd).toBe(0);
    expect(paused.diagnostics[0]?.error).toContain('2026-12-23T00:00:00.000Z');

    vi.setSystemTime(new Date('2026-12-23T00:00:00.000Z'));
    await tick();
    expect(searchCalls()).toBe(1);
    expect(alerts()).toBe(1);

    searchesLeft = 5000;
    searchReply = () => Response.json({ organic_results: [] });
    vi.setSystemTime(new Date('2026-12-24T00:00:00.000Z'));
    const resumed = await tick();
    expect(resumed.queriesAnswered).toBe(10);
    expect(searchCalls()).toBe(11);
    expect(alerts()).toBe(1);

    searchReply = reject(OUT_OF_SEARCHES, 429);
    await tick();
    expect(alerts()).toBe(2);
  });

  it('never pauses a search a person is waiting for, and resumes the job when it works', async () => {
    await tick();
    expect(await searchWeb('artist playlist')).toEqual([]);
    expect(searchCalls()).toBe(2);
    expect(alerts()).toBe(1);

    const link = 'https://open.spotify.com/playlist/one';
    searchReply = () =>
      Response.json({ organic_results: [{ link, title: 'This Is' }] });
    expect(await searchWeb('artist playlist')).toMatchObject([{ link }]);

    searchReply = () => Response.json({ organic_results: [] });
    const resumed = await tick();
    expect(resumed.queriesAnswered).toBe(10);
    expect(alerts()).toBe(1);
  });

  it('searches again when the account endpoint cannot answer', async () => {
    await tick();
    searchesLeft = null;
    vi.setSystemTime(new Date('2026-12-23T00:00:00.000Z'));
    const pending = tick();
    await vi.runAllTimersAsync();
    await pending;

    expect(searchCalls()).toBe(2);
    expect(alerts()).toBe(1);
  });

  it.each([
    ['hourly throughput limit', 'Hourly throughput limit exceeded', 429],
    ['invalid key', 'Invalid API key', 401],
  ])(
    'reports every %s failure and keeps searching',
    async (_, error, status) => {
      searchReply = reject(error, status);
      await tick();
      await tick();

      expect(searchCalls()).toBe(2);
      expect(mocks.captureError).toHaveBeenCalledTimes(2);
      expect(mocks.captureError).toHaveBeenLastCalledWith(
        'SerpAPI error',
        expect.objectContaining({ message: error }),
        expect.anything()
      );
    }
  );

  it('reports a provider outage once per failed search', async () => {
    searchReply = reject('Internal error', 500);
    await tick();

    expect(searchCalls()).toBe(10);
    expect(mocks.captureError).toHaveBeenCalledTimes(10);
  });

  it('reports a timed-out search as an error', async () => {
    searchReply = () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    };
    await tick();

    expect(mocks.captureError).toHaveBeenCalledWith(
      'Discovery query provider failure',
      expect.objectContaining({
        message: expect.stringContaining('timed out'),
      }),
      expect.anything()
    );
  });

  it('keeps alerting when Redis cannot remember the outage', async () => {
    mocks.getRedis.mockReturnValue(null);
    await tick();
    await tick();

    expect(searchCalls()).toBe(2);
    expect(alerts()).toBe(2);
  });
});
