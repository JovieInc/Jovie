import type { ExtensionSummaryResponse } from '@jovie/extension-contracts';
import { describe, expect, it } from 'vitest';
import {
  activateExtensionSessionCache,
  clearExtensionSessionCache,
  type ExtensionStorageArea,
  getSummaryCacheKey,
  readCachedSummary,
  writeCachedSummary,
} from './session-cache';

class MemoryStorage implements ExtensionStorageArea {
  readonly values: Record<string, unknown> = {};

  async get(
    keys?: string | string[] | Record<string, unknown> | null
  ): Promise<Record<string, unknown>> {
    if (keys === undefined || keys === null) return { ...this.values };

    const requestedKeys =
      typeof keys === 'string'
        ? [keys]
        : Array.isArray(keys)
          ? keys
          : Object.keys(keys);

    return Object.fromEntries(
      requestedKeys
        .filter(key => key in this.values)
        .map(key => [key, this.values[key]])
    );
  }

  async set(items: Record<string, unknown>): Promise<void> {
    Object.assign(this.values, items);
  }

  async remove(keys: string | string[]): Promise<void> {
    for (const key of typeof keys === 'string' ? [keys] : keys) {
      delete this.values[key];
    }
  }
}

const summary: ExtensionSummaryResponse = {
  subject: 'account-a',
  status: 'ready',
  context: {
    pageKind: 'release',
    host: 'distrokid.com',
    url: 'https://distrokid.com/new-release',
    title: 'New release',
    statusLabel: 'DistroKid Release Form',
  },
  shellCopy: {
    title: 'Release Metadata Is Ready',
    body: 'Review the release metadata.',
  },
  suggestion: null,
  entities: [],
  discoverySuggestions: [],
};

describe('extension session cache', () => {
  it('binds summary records and keys to the authenticated subject', async () => {
    const storage = new MemoryStorage();
    const tabUrl = 'https://distrokid.com/new-release';

    await activateExtensionSessionCache(storage, 'account-a');
    await writeCachedSummary(storage, 'account-a', tabUrl, summary);

    expect(await readCachedSummary(storage, 'account-a', tabUrl)).toEqual(
      summary
    );
    expect(await readCachedSummary(storage, 'account-b', tabUrl)).toBeNull();
    expect(getSummaryCacheKey('account-a', tabUrl)).not.toBe(
      getSummaryCacheKey('account-b', tabUrl)
    );
    await expect(
      writeCachedSummary(storage, 'account-b', tabUrl, summary)
    ).rejects.toThrow('different subject');
  });

  it('purges the previous account when the live subject changes', async () => {
    const storage = new MemoryStorage();
    const tabUrl = 'https://distrokid.com/new-release';

    await activateExtensionSessionCache(storage, 'account-a');
    await writeCachedSummary(storage, 'account-a', tabUrl, summary);
    await storage.set({
      extensionFlagsCache: { signedIn: true },
      [`extensionSummaryCache:${tabUrl}`]: { payload: summary },
    });

    await activateExtensionSessionCache(storage, 'account-b');

    expect(await readCachedSummary(storage, 'account-a', tabUrl)).toBeNull();
    expect(storage.values.extensionFlagsCache).toBeUndefined();
    expect(storage.values[`extensionSummaryCache:${tabUrl}`]).toBeUndefined();
    expect(storage.values.extensionActiveSubject).toBe('account-b');
  });

  it('clears account data while preserving unrelated extension settings', async () => {
    const storage = new MemoryStorage();
    const tabUrl = 'https://distrokid.com/new-release';

    await storage.set({ apiBaseUrl: 'https://staging.jov.ie' });
    await activateExtensionSessionCache(storage, 'account-a');
    await writeCachedSummary(storage, 'account-a', tabUrl, summary);

    await clearExtensionSessionCache(storage);

    expect(await readCachedSummary(storage, 'account-a', tabUrl)).toBeNull();
    expect(storage.values.extensionActiveSubject).toBeUndefined();
    expect(storage.values.apiBaseUrl).toBe('https://staging.jov.ie');
  });
});
