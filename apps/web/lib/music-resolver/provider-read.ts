import 'server-only';
import { deezerFeedAllowed } from '@/lib/music-resolver/parity/permissions';

import {
  classifyDeezerError,
  isCacheable,
  outcomeFromError,
  outcomeFromHttp,
  type ProviderHealth,
  type ProviderOutcome,
} from './provider-outcome';

/**
 * The one boundary every public read crosses: bounded timeout, abort
 * propagation, egress budget, coalescing, TTL replay, and a classification
 * that keeps an outage out of "no such track".
 */

export const DEFAULT_PROVIDER_TIMEOUT_MS = 8_000;

/** Same identity MusicBrainz requires. Deezer's edge scores a nameless client. */
const PROVIDER_USER_AGENT = 'Jovie/1.0.0 (https://jov.ie)';

const POSITIVE_TTL_MS = 10 * 60_000;
const NEGATIVE_TTL_MS = 60_000;
const MAX_ENTRIES = 512;

type Clock = () => number;

interface CacheEntry {
  readonly value: unknown;
  readonly expiresAt: number;
}

const entries = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();

/** Test seam: the cache is process-wide, suites must start from a clean slate. */
export function resetProviderCachesForTests(): void {
  entries.clear();
  inFlight.clear();
}

function cacheGet<T>(
  key: string,
  clock: Clock
): ProviderOutcome<T> | undefined {
  const entry = entries.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= clock()) {
    entries.delete(key);
    return undefined;
  }
  entries.delete(key);
  entries.set(key, entry);
  return entry.value as ProviderOutcome<T>;
}

function cacheSet(key: string, value: unknown, ttlMs: number, clock: Clock) {
  if (ttlMs <= 0) return;
  entries.delete(key);
  entries.set(key, { value, expiresAt: clock() + ttlMs });
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next();
    if (oldest.done) break;
    entries.delete(oldest.value);
  }
}

function raceAbort<T>(
  shared: Promise<ProviderOutcome<T>>,
  signal: AbortSignal
): Promise<ProviderOutcome<T>> {
  if (signal.aborted) return Promise.resolve({ status: 'aborted' });
  return new Promise(resolve => {
    const onAbort = () => resolve({ status: 'aborted' as const });
    signal.addEventListener('abort', onAbort, { once: true });
    void shared
      .finally(() => signal.removeEventListener('abort', onAbort))
      .then(resolve, () =>
        resolve({ status: 'upstream_error', httpStatus: null })
      );
  });
}

/** Cache first, then coalesce, then load. A waiter's abort cancels only it. */
function readThroughCache<T>(
  key: string,
  signal: AbortSignal | undefined,
  clock: Clock,
  load: () => Promise<ProviderOutcome<T>>
): Promise<ProviderOutcome<T>> {
  const cached = cacheGet<T>(key, clock);
  if (cached) return Promise.resolve(cached);
  const existing = inFlight.get(key) as Promise<ProviderOutcome<T>> | undefined;
  const shared =
    existing ??
    load()
      .then(outcome => {
        if (outcome.status === 'ok') {
          cacheSet(key, outcome, POSITIVE_TTL_MS, clock);
        } else if (isCacheable(outcome)) {
          cacheSet(key, outcome, NEGATIVE_TTL_MS, clock);
        }
        return outcome;
      })
      .finally(() => inFlight.delete(key));
  inFlight.set(key, shared);
  return signal ? raceAbort(shared, signal) : shared;
}

/** Cache and coalesce a non-fetch read; the Spotify client owns its own fetch. */
export function readThroughProviderCache<T>(options: {
  readonly key: string;
  readonly signal?: AbortSignal;
  readonly load: () => Promise<ProviderOutcome<T>>;
}): Promise<ProviderOutcome<T>> {
  return readThroughCache(options.key, options.signal, Date.now, options.load);
}

export interface EgressLimiter {
  limit(identifier: string): Promise<{
    readonly success: boolean;
    readonly reset?: Date;
    readonly degraded?: boolean;
    readonly unavailable?: boolean;
  }>;
}

export interface GuardedReadOptions {
  readonly provider: string;
  readonly url: string;
  readonly signal?: AbortSignal;
  readonly fetcher?: typeof fetch;
  readonly timeoutMs?: number;
  readonly redirect?: RequestRedirect;
  readonly now?: Clock;
  /** Provider egress budget; `undefined` resolves the platform limiter lazily. */
  readonly limiter?: EgressLimiter | null;
  readonly limiterKey?: string;
  /** `null` bypasses both the cache and coalescing. */
  readonly cacheKey?: string | null;
  readonly health?: ProviderHealth;
  /** Reclassify a 2xx body before it is cached: Deezer reports quota in a 200. */
  readonly classify?: (value: unknown) => ProviderOutcome<unknown> | null;
}

const LIMITER_KEYS: Readonly<Record<string, string>> = {
  apple_music: 'music-resolver:apple-music',
  deezer: 'music-resolver:deezer',
};

async function defaultLimiter(provider: string): Promise<EgressLimiter | null> {
  if (!(provider in LIMITER_KEYS)) return null;
  try {
    const limiters = await import('@/lib/rate-limit');
    return provider === 'apple_music'
      ? limiters.appleMusicLookupLimiter
      : limiters.deezerLookupLimiter;
  } catch {
    // A limiter we cannot load must not take the resolve path down with it.
    return null;
  }
}

/** A limiter missing its shared backend is advisory, never backpressure. */
async function acquireEgress(
  limiter: EgressLimiter | null,
  key: string,
  clock: Clock
): Promise<ProviderOutcome<never> | null> {
  if (!limiter) return null;
  let decision: Awaited<ReturnType<EgressLimiter['limit']>>;
  try {
    decision = await limiter.limit(key);
  } catch {
    return null;
  }
  if (decision.success || decision.unavailable || decision.degraded)
    return null;
  return {
    status: 'rate_limited',
    retryAfterMs: decision.reset
      ? Math.max(0, decision.reset.getTime() - clock())
      : null,
  };
}

/**
 * Deezer reports quota (code 4) inside the body, sometimes on a non-200.
 * Only that envelope is a rate limit; an HTML 403 stays an upstream error.
 */
async function deezerQuotaBody(response: {
  json: () => Promise<unknown>;
}): Promise<ProviderOutcome<never> | null> {
  try {
    const classified = classifyDeezerError(await response.json());
    return classified?.status === 'rate_limited' ||
      classified?.status === 'upstream_error'
      ? classified
      : null;
  } catch {
    return null;
  }
}

/** A stub transport may omit the header bag; a real response never does. */
function retryAfterHeader(response: unknown): string | null {
  const headers = (
    response as { headers?: { get?: (name: string) => string | null } }
  ).headers;
  return typeof headers?.get === 'function' ? headers.get('retry-after') : null;
}

async function attempt(
  options: GuardedReadOptions,
  clock: Clock
): Promise<ProviderOutcome<unknown>> {
  const limiter =
    options.limiter === undefined
      ? await defaultLimiter(options.provider)
      : options.limiter;
  const denied = await acquireEgress(
    limiter,
    options.limiterKey ?? LIMITER_KEYS[options.provider] ?? options.provider,
    clock
  );
  if (denied) return denied;
  if (options.signal?.aborted) return { status: 'aborted' };

  const timeout = AbortSignal.timeout(
    options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS
  );
  const signal = options.signal
    ? AbortSignal.any([timeout, options.signal])
    : timeout;

  try {
    const response = await (options.fetcher ?? fetch)(options.url, {
      signal,
      headers: {
        accept: 'application/json',
        'user-agent': PROVIDER_USER_AGENT,
      },
      ...(options.redirect ? { redirect: options.redirect } : {}),
    });
    if (!response.ok && options.provider === 'deezer') {
      const quota = await deezerQuotaBody(response);
      if (quota) return quota;
    }
    const classified = outcomeFromHttp(
      response,
      retryAfterHeader(response),
      clock()
    );
    if (classified) return classified;
    try {
      const value = (await response.json()) as unknown;
      return options.classify?.(value) ?? { status: 'ok', value };
    } catch {
      return { status: 'upstream_error', httpStatus: response.status };
    }
  } catch (error) {
    return outcomeFromError(error, {
      timedOut: timeout.aborted,
      aborted: options.signal?.aborted === true,
    });
  }
}

export async function readGuardedProviderJson(
  options: GuardedReadOptions
): Promise<ProviderOutcome<unknown>> {
  const clock = options.now ?? Date.now;
  let outcome: ProviderOutcome<unknown>;
  if (options.signal?.aborted) {
    outcome = { status: 'aborted' };
  } else if (
    (options.provider === 'deezer' ||
      providerForUrl(options.url) === 'deezer') &&
    !deezerFeedAllowed()
  ) {
    outcome = { status: 'upstream_error', httpStatus: null };
  } else if (options.cacheKey === null) {
    outcome = await attempt(options, clock);
  } else {
    // A coalesced read is bounded by its own timeout so one caller's
    // cancellation cannot kill another caller's request. Each caller still
    // observes its own abort immediately.
    outcome = await readThroughCache(
      options.cacheKey ?? options.url,
      options.signal,
      clock,
      () => attempt({ ...options, signal: undefined }, clock)
    );
  }
  options.health?.record(options.provider, outcome);
  return outcome;
}

const PROVIDER_HOSTS: ReadonlyArray<readonly [string, string]> = [
  ['itunes.apple.com', 'apple_music'],
  ['api.deezer.com', 'deezer'],
];

function providerForUrl(url: string): string {
  try {
    const host = new URL(url).hostname;
    return (
      PROVIDER_HOSTS.find(([candidate]) => candidate === host)?.[1] ?? host
    );
  } catch {
    return url;
  }
}

/** Bounded reader for one provider over a fixed timeout and health ledger. */
export function createProviderReader(options: {
  readonly health: ProviderHealth;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}) {
  return (url: string) => {
    const provider = providerForUrl(url);
    return readGuardedProviderJson({
      ...options,
      provider,
      url,
      // Search used to treat a 200 quota body as an empty catalog.
      ...(provider === 'deezer' ? { classify: classifyDeezerError } : {}),
    });
  };
}
