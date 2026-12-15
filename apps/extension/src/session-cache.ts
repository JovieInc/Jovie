import type { ExtensionSummaryResponse } from '@jovie/extension-contracts';

const ACTIVE_SUBJECT_KEY = 'extensionActiveSubject';
const LEGACY_FLAGS_CACHE_KEY = 'extensionFlagsCache';
const LEGACY_PREFIX = 'extensionSummaryCache:';
const SUMMARY_CACHE_PREFIX = 'extensionSummaryCache:v2:';
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 50;

export interface ExtensionStorageArea {
  get(
    keys?: string | string[] | Record<string, unknown> | null
  ): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

interface SummaryScope {
  readonly origin: string;
  readonly subject: string;
  readonly tabUrl: string;
}

interface CachedSummary {
  readonly version: 2;
  readonly subject: string;
  readonly tabKey: string;
  readonly payload: ExtensionSummaryResponse;
  readonly cachedAt: number;
}

function originPrefix(origin: string) {
  return `${SUMMARY_CACHE_PREFIX}${encodeURIComponent(origin)}:`;
}

function getSummaryCacheKey({ origin, subject, tabUrl }: SummaryScope) {
  return `${originPrefix(origin)}${encodeURIComponent(subject)}:${encodeURIComponent(
    tabUrl
  )}`;
}

function isFresh(cachedAt: unknown): cachedAt is number {
  const now = Date.now();
  return (
    typeof cachedAt === 'number' &&
    cachedAt <= now &&
    now - cachedAt < CACHE_TTL_MS
  );
}

function updateCache(update: () => Promise<void>) {
  return navigator.locks?.request(SUMMARY_CACHE_PREFIX, update) ?? update();
}

export async function activateExtensionSessionCache(
  storage: ExtensionStorageArea | undefined,
  origin: string,
  subject: string | null
) {
  if (!storage) return;

  await updateCache(async () => {
    const values = await storage.get(null);
    const originKey = originPrefix(origin);
    const subjectKey =
      subject === null ? null : `${originKey}${encodeURIComponent(subject)}:`;
    const accountBoundKeys = Object.keys(values).filter(
      key =>
        key === ACTIVE_SUBJECT_KEY ||
        key === LEGACY_FLAGS_CACHE_KEY ||
        (key.startsWith(LEGACY_PREFIX) &&
          !key.startsWith(SUMMARY_CACHE_PREFIX)) ||
        (key.startsWith(originKey) &&
          (!subjectKey || !key.startsWith(subjectKey)))
    );
    if (accountBoundKeys.length > 0) {
      await storage.remove(accountBoundKeys);
    }
  });
}

export async function readCachedSummary(
  storage: ExtensionStorageArea | undefined,
  scope: SummaryScope
) {
  if (!storage) return null;
  const { subject } = scope;
  const cacheKey = getSummaryCacheKey(scope);
  const values = await storage.get(cacheKey);
  const cached = values[cacheKey];
  if (!cached || typeof cached !== 'object') return null;

  const parsed = cached as Partial<CachedSummary>;
  if (
    parsed.version !== 2 ||
    parsed.subject !== subject ||
    parsed.tabKey !== cacheKey ||
    parsed.payload?.subject !== subject ||
    !isFresh(parsed.cachedAt)
  ) {
    return null;
  }

  return parsed.payload;
}

export async function writeCachedSummary(
  storage: ExtensionStorageArea | undefined,
  scope: SummaryScope,
  payload: ExtensionSummaryResponse
) {
  if (!storage) return;
  const { subject } = scope;
  const cacheKey = getSummaryCacheKey(scope);
  if (payload.subject !== subject) {
    throw new Error('Cannot cache a summary for a different subject.');
  }

  const value: CachedSummary = {
    version: 2,
    subject,
    tabKey: cacheKey,
    payload,
    cachedAt: Date.now(),
  };

  await updateCache(async () => {
    const entries = Object.entries(await storage.get(null))
      .filter(
        ([key]) => key.startsWith(SUMMARY_CACHE_PREFIX) && key !== cacheKey
      )
      .map(([key, cached]) => ({
        key,
        cachedAt: (cached as CachedSummary | null)?.cachedAt ?? 0,
      }));
    const newest = entries
      .reverse()
      .filter(entry => isFresh(entry.cachedAt))
      .sort((a, b) => b.cachedAt - a.cachedAt)
      .slice(0, MAX_CACHE_ENTRIES - 1);
    const keep = new Set(newest.map(entry => entry.key));
    const evicted = entries
      .filter(entry => !keep.has(entry.key))
      .map(entry => entry.key);
    if (evicted.length) await storage.remove(evicted);
    await storage.set({ [cacheKey]: value });
  });
}
