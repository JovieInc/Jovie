import { serverFetch } from '@/lib/http/server-fetch';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';
import { SEARCH_API_TIMEOUT_MS } from './constants';

/** Present while scheduled runs must not call SerpAPI. Holds the next recheck time. */
const PAUSED_KEY = 'leads:serpapi:paused:v1';
/** Present from the first rejected search until a search works again. */
const OUTAGE_KEY = 'leads:serpapi:out-of-searches:v1';
/** An outage longer than one monthly quota period alerts again. */
const OUTAGE_TTL_SECONDS = 31 * 24 * 60 * 60;

export interface SearchQuotaState {
  /** When set, do not call SerpAPI before this time. */
  pausedUntil: string | null;
  /** The account ran out of searches and no search has worked since. */
  outageOpen: boolean;
}

function logStoreFailure(action: string, error: unknown): void {
  logger.warn(`[leads] search quota ${action} unavailable`, {
    error: error instanceof Error ? error.message : String(error),
  });
}

function nextUtcMidnight(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  );
}

async function pauseUntilNextRecheck(): Promise<string> {
  const now = new Date();
  const recheckAt = nextUtcMidnight(now);
  await getRedis()?.set(PAUSED_KEY, recheckAt.toISOString(), {
    px: recheckAt.getTime() - now.getTime(),
  });
  return recheckAt.toISOString();
}

/** Free endpoint: it does not use a search. Null when the answer is unknown. */
async function readSearchesLeft(apiKey: string): Promise<number | null> {
  const url = new URL('https://serpapi.com/account.json');
  url.searchParams.set('api_key', apiKey);
  try {
    const response = await serverFetch(url, {
      timeoutMs: SEARCH_API_TIMEOUT_MS,
      context: 'SerpAPI account',
    });
    if (!response.ok) return null;
    const account = (await response.json()) as {
      total_searches_left?: unknown;
    };
    return typeof account.total_searches_left === 'number'
      ? account.total_searches_left
      : null;
  } catch {
    return null;
  }
}

/**
 * Whether SerpAPI may be called. Only a scheduled run is paused: a search a
 * person is waiting for always goes ahead. After an outage, each UTC day asks
 * the account for its remaining searches before a scheduled run searches again.
 * If Redis or the account endpoint cannot answer, the search goes ahead and
 * reports its own result.
 */
export async function getSearchQuotaState(
  apiKey: string,
  scheduled: boolean
): Promise<SearchQuotaState> {
  try {
    const redis = getRedis();
    if (!redis) return { pausedUntil: null, outageOpen: false };
    const [pausedUntil, outage] = await redis.mget<[string | null, unknown]>(
      PAUSED_KEY,
      OUTAGE_KEY
    );
    const outageOpen = Boolean(outage);
    if (!scheduled) return { pausedUntil: null, outageOpen };
    if (pausedUntil || !outageOpen) return { pausedUntil, outageOpen };
    return (await readSearchesLeft(apiKey)) === 0
      ? { pausedUntil: await pauseUntilNextRecheck(), outageOpen }
      : { pausedUntil: null, outageOpen };
  } catch (error) {
    logStoreFailure('read', error);
    return { pausedUntil: null, outageOpen: false };
  }
}

/**
 * Pause SerpAPI after it said the account has no searches left. Returns true
 * when the caller must send the alert: SET NX gives it to one caller per
 * outage, and without Redis every caller alerts so the outage is never silent.
 */
export async function openSearchQuotaOutage(): Promise<boolean> {
  try {
    const redis = getRedis();
    if (!redis) return true;
    await pauseUntilNextRecheck();
    const claimed = await redis.set(OUTAGE_KEY, new Date().toISOString(), {
      nx: true,
      ex: OUTAGE_TTL_SECONDS,
    });
    return claimed === 'OK';
  } catch (error) {
    logStoreFailure('pause', error);
    return true;
  }
}

/** A search worked: resume scheduled runs, and let the next outage alert. */
export async function closeSearchQuotaOutage(): Promise<void> {
  try {
    await getRedis()?.del(PAUSED_KEY, OUTAGE_KEY);
  } catch (error) {
    logStoreFailure('reset', error);
  }
}
