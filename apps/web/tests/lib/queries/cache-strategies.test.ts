import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FREQUENT_CACHE,
  PAGINATED_CACHE,
  REALTIME_CACHE,
  STABLE_CACHE,
  STANDARD_CACHE,
  STATIC_CACHE,
} from '@/lib/queries/cache-strategies';

const MINUTE = 60_000;
const queryKey = ['cache-strategy'];
const strategies = [
  {
    name: 'realtime',
    options: REALTIME_CACHE,
    staleMinutes: 0,
    retentionMinutes: 5,
    refetchOnMount: true,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  },
  {
    name: 'frequent',
    options: FREQUENT_CACHE,
    staleMinutes: 1,
    retentionMinutes: 10,
    refetchOnMount: true,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  },
  {
    name: 'standard',
    options: STANDARD_CACHE,
    staleMinutes: 5,
    retentionMinutes: 30,
    refetchOnMount: true,
    refetchOnFocus: false,
    refetchOnReconnect: true,
  },
  {
    name: 'stable',
    options: STABLE_CACHE,
    staleMinutes: 15,
    retentionMinutes: 60,
    refetchOnMount: false,
    refetchOnFocus: false,
    refetchOnReconnect: true,
  },
  {
    name: 'static',
    options: STATIC_CACHE,
    staleMinutes: 60,
    retentionMinutes: 120,
    refetchOnMount: false,
    refetchOnFocus: false,
    refetchOnReconnect: false,
  },
  {
    name: 'paginated',
    options: PAGINATED_CACHE,
    staleMinutes: 5,
    retentionMinutes: 30,
    refetchOnMount: false,
    refetchOnFocus: false,
    refetchOnReconnect: true,
  },
];

describe('cache strategies', () => {
  let client: QueryClient;
  let unsubscribe: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    client = new QueryClient();
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = undefined;
    client.clear();
    vi.useRealTimers();
  });

  describe.each(strategies)('$name cache', strategy => {
    function seedCache() {
      const options = {
        ...strategy.options,
        queryKey,
        queryFn: async () => 'updated data',
      };
      client.setQueryDefaults(queryKey, strategy.options);
      client.setQueryData(queryKey, 'cached data');
      return new QueryObserver(client, options);
    }

    it('marks cached data stale at the configured age', () => {
      const observer = seedCache();
      const options = client.defaultQueryOptions(observer.options);
      const staleAge = strategy.staleMinutes * MINUTE;
      if (staleAge > 0) {
        vi.advanceTimersByTime(staleAge - 1);
        expect(observer.getOptimisticResult(options).isStale).toBe(false);
        vi.advanceTimersByTime(1);
      }
      expect(observer.getOptimisticResult(options).isStale).toBe(true);
    });

    it('uses the expected data after subscribing to a stale query', async () => {
      const observer = seedCache();
      vi.advanceTimersByTime(strategy.staleMinutes * MINUTE);
      unsubscribe = observer.subscribe(() => {});
      await vi.advanceTimersByTimeAsync(0);

      expect(observer.getCurrentResult().data).toBe(
        strategy.refetchOnMount ? 'updated data' : 'cached data'
      );
    });

    it('keeps unused data until the retention window expires', () => {
      seedCache();
      vi.advanceTimersByTime(strategy.retentionMinutes * MINUTE - 1);
      expect(client.getQueryData(queryKey)).toBe('cached data');
      vi.advanceTimersByTime(1);
      expect(client.getQueryData(queryKey)).toBeUndefined();
    });

    it.each([
      ['focus', strategy.refetchOnFocus],
      ['reconnect', strategy.refetchOnReconnect],
    ] as const)('uses the expected data after %s', async (event, refetch) => {
      const observer = seedCache();
      unsubscribe = observer.subscribe(() => {});
      await vi.advanceTimersByTimeAsync(0);
      client.setQueryData(queryKey, 'cached data');
      vi.advanceTimersByTime(strategy.staleMinutes * MINUTE);

      const cache = client.getQueryCache();
      if (event === 'focus') {
        cache.onFocus();
      } else {
        cache.onOnline();
      }
      await vi.advanceTimersByTimeAsync(0);

      expect(observer.getCurrentResult().data).toBe(
        refetch ? 'updated data' : 'cached data'
      );
    });
  });

  it('does not poll realtime data without an explicit interval', async () => {
    const observer = new QueryObserver(client, {
      ...REALTIME_CACHE,
      queryKey,
      queryFn: vi
        .fn<() => Promise<string>>()
        .mockResolvedValueOnce('initial data')
        .mockResolvedValue('polled data'),
    });
    unsubscribe = observer.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(MINUTE);

    expect(observer.getCurrentResult().data).toBe('initial data');
  });
});
