import type { ExtensionSummaryResponse } from '@jovie/extension-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activateExtensionSessionCache,
  type ExtensionStorageArea,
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
    host: 'workstation.awal.com',
    url: 'https://workstation.awal.com/new-release',
    title: 'New release',
    statusLabel: 'AWAL Project Form',
  },
  shellCopy: {
    title: 'Release Metadata Is Ready',
    body: 'Review the release metadata.',
  },
  suggestion: null,
  entities: [],
  discoverySuggestions: [],
};

const prod = {
  origin: 'https://jov.ie',
  subject: summary.subject,
  tabUrl: 'https://workstation.awal.com/new-release',
};
const staging = { ...prod, origin: 'https://staging.jov.ie' };

afterEach(() => vi.useRealTimers());

describe('extension session cache', () => {
  it('isolates records by API origin, authenticated subject, and tab URL', async () => {
    const storage = new MemoryStorage();
    const stagingSummary = {
      ...summary,
      shellCopy: { title: 'Staging', body: '' },
    };
    await writeCachedSummary(storage, prod, summary);
    await writeCachedSummary(storage, staging, stagingSummary);

    expect(await readCachedSummary(storage, prod)).toEqual(summary);
    expect(await readCachedSummary(storage, staging)).toEqual(stagingSummary);
    const otherAccount = { ...prod, subject: 'account-b' };
    expect(await readCachedSummary(storage, otherAccount)).toBeNull();
    expect(
      await readCachedSummary(storage, {
        ...prod,
        tabUrl: `${prod.tabUrl}?draft=2`,
      })
    ).toBeNull();
    await expect(
      writeCachedSummary(storage, otherAccount, summary)
    ).rejects.toThrow('different subject');
  });

  it('purges legacy entries and the previous account only in its origin', async () => {
    const storage = new MemoryStorage();

    await writeCachedSummary(storage, prod, summary);
    await writeCachedSummary(storage, staging, summary);
    await storage.set({
      extensionFlagsCache: { signedIn: true },
      extensionActiveSubject: summary.subject,
      [`extensionSummaryCache:${prod.tabUrl}`]: { payload: summary },
    });

    await activateExtensionSessionCache(storage, prod.origin, 'account-b');

    expect(await readCachedSummary(storage, prod)).toBeNull();
    expect(await readCachedSummary(storage, staging)).toEqual(summary);
    expect(storage.values.extensionFlagsCache).toBeUndefined();
    expect(storage.values.extensionActiveSubject).toBeUndefined();
    expect(
      storage.values[`extensionSummaryCache:${prod.tabUrl}`]
    ).toBeUndefined();
  });

  it('clears signed-out origin data while preserving unrelated extension settings', async () => {
    const storage = new MemoryStorage();
    await storage.set({ apiBaseUrl: staging.origin });
    await writeCachedSummary(storage, prod, summary);
    await activateExtensionSessionCache(storage, prod.origin, null);
    expect(await readCachedSummary(storage, prod)).toBeNull();
    expect(storage.values.apiBaseUrl).toBe(staging.origin);
  });

  it('expires entries at five minutes and evicts expired entries on write', async () => {
    const storage = new MemoryStorage();
    vi.useFakeTimers();
    const start = Date.now();
    await writeCachedSummary(storage, prod, summary);
    vi.setSystemTime(start + 299_999);
    expect(await readCachedSummary(storage, prod)).toEqual(summary);
    vi.setSystemTime(start + 300_000);
    expect(await readCachedSummary(storage, prod)).toBeNull();
    await writeCachedSummary(storage, staging, summary);
    expect(
      Object.keys(storage.values).some(key =>
        key.includes(encodeURIComponent(prod.origin))
      )
    ).toBe(false);
  });

  it('evicts the oldest records globally at 50 entries, including tied timestamps', async () => {
    const storage = new MemoryStorage();
    vi.useFakeTimers();
    await writeCachedSummary(storage, prod, summary);
    for (let n = 0; n < 50; n += 1) {
      await writeCachedSummary(
        storage,
        { ...staging, tabUrl: `${staging.tabUrl}/${n}` },
        summary
      );
    }
    expect(await readCachedSummary(storage, prod)).toBeNull();
    expect(
      await readCachedSummary(storage, {
        ...staging,
        tabUrl: `${staging.tabUrl}/0`,
      })
    ).toEqual(summary);
    expect(
      await readCachedSummary(storage, {
        ...staging,
        tabUrl: `${staging.tabUrl}/49`,
      })
    ).toEqual(summary);
  });
});
