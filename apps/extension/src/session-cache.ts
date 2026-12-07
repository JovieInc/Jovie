import type { ExtensionSummaryResponse } from '@jovie/extension-contracts';

const ACTIVE_SUBJECT_KEY = 'extensionActiveSubject';
const LEGACY_FLAGS_CACHE_KEY = 'extensionFlagsCache';
const SUMMARY_CACHE_PREFIX = 'extensionSummaryCache:';

export interface ExtensionStorageArea {
  get(
    keys?: string | string[] | Record<string, unknown> | null
  ): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

interface CachedSummary {
  readonly version: 1;
  readonly subject: string;
  readonly tabKey: string;
  readonly payload: ExtensionSummaryResponse;
  readonly cachedAt: number;
}

export function getSummaryCacheKey(subject: string, tabUrl: string | null) {
  if (!subject || !tabUrl) return null;

  return `${SUMMARY_CACHE_PREFIX}${encodeURIComponent(subject)}:${encodeURIComponent(
    tabUrl
  )}`;
}

export async function clearExtensionSessionCache(
  storage: ExtensionStorageArea | undefined
) {
  if (!storage) return;

  const values = await storage.get(null);
  const accountBoundKeys = Object.keys(values).filter(
    key =>
      key === ACTIVE_SUBJECT_KEY ||
      key === LEGACY_FLAGS_CACHE_KEY ||
      key.startsWith(SUMMARY_CACHE_PREFIX)
  );

  if (accountBoundKeys.length > 0) {
    await storage.remove(accountBoundKeys);
  }
}

export async function activateExtensionSessionCache(
  storage: ExtensionStorageArea | undefined,
  subject: string
) {
  if (!storage) return;

  const values = await storage.get(ACTIVE_SUBJECT_KEY);
  const activeSubject = values[ACTIVE_SUBJECT_KEY];

  if (activeSubject !== subject) {
    await clearExtensionSessionCache(storage);
  }

  await storage.set({ [ACTIVE_SUBJECT_KEY]: subject });
}

export async function readCachedSummary(
  storage: ExtensionStorageArea | undefined,
  subject: string,
  tabUrl: string | null
) {
  const cacheKey = getSummaryCacheKey(subject, tabUrl);
  if (!storage || !cacheKey) return null;

  const values = await storage.get(cacheKey);
  const cached = values[cacheKey];
  if (!cached || typeof cached !== 'object') return null;

  const parsed = cached as Partial<CachedSummary>;
  if (
    parsed.version !== 1 ||
    parsed.subject !== subject ||
    parsed.tabKey !== cacheKey ||
    !parsed.payload ||
    typeof parsed.payload !== 'object' ||
    parsed.payload.subject !== subject
  ) {
    return null;
  }

  return parsed.payload;
}

export async function writeCachedSummary(
  storage: ExtensionStorageArea | undefined,
  subject: string,
  tabUrl: string | null,
  payload: ExtensionSummaryResponse
) {
  const cacheKey = getSummaryCacheKey(subject, tabUrl);
  if (!storage || !cacheKey) return;
  if (payload.subject !== subject) {
    throw new Error('Cannot cache a summary for a different subject.');
  }

  const value: CachedSummary = {
    version: 1,
    subject,
    tabKey: cacheKey,
    payload,
    cachedAt: Date.now(),
  };

  await storage.set({ [cacheKey]: value });
}
