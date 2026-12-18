import {
  credentialState,
  emptyLedger,
  MemoryLedgerStore,
} from '@jovie/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RedisLedgerStore,
  resetWebLedgerStoreForTests,
  resolveWebLedgerStore,
} from './ledger-bridge';

vi.mock('server-only', () => ({}));

const hoisted = vi.hoisted(() => ({
  getRedis: vi.fn(),
}));

vi.mock('@/lib/redis', () => ({
  getRedis: hoisted.getRedis,
}));

function mockRedis() {
  const locks = new Map<string, string>();
  const data = new Map<string, string>();
  return {
    locks,
    data,
    async set(
      key: string,
      value: string,
      options?: { nx?: boolean; ex?: number }
    ) {
      if (options?.nx && locks.has(key)) return null;
      if (options?.nx) {
        locks.set(key, value);
        return 'OK';
      }
      data.set(key, value);
      return 'OK';
    },
    async get<T>(key: string): Promise<T | null> {
      if (locks.has(key)) return locks.get(key) as T;
      const raw = data.get(key);
      return raw === undefined ? null : (raw as T);
    },
    async del(key: string) {
      locks.delete(key);
      data.delete(key);
      return 1;
    },
  };
}

describe('RedisLedgerStore', () => {
  it('serializes concurrent transactions for one provider', async () => {
    const redis = mockRedis();
    const store = new RedisLedgerStore(redis as never, () => Date.now(), {
      lockTimeoutMs: 5_000,
    });
    await Promise.all(
      Array.from({ length: 20 }, () =>
        store.transact('linear', ledger => {
          const state = credentialState(ledger, 'scope', Date.now());
          state.lastWriteAt += 1;
        })
      )
    );
    const ledger = await store.read('linear');
    expect(ledger.credentials.scope?.lastWriteAt).toBe(20);
  });

  it('returns a fresh ledger when Redis has no snapshot', async () => {
    const store = new RedisLedgerStore(mockRedis() as never);
    const ledger = await store.read('github');
    expect(ledger).toEqual(emptyLedger('github'));
  });
});

describe('resolveWebLedgerStore', () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    resetWebLedgerStoreForTests();
    hoisted.getRedis.mockReturnValue(null);
    process.env = { ...envBackup };
  });

  afterEach(() => {
    process.env = envBackup;
    resetWebLedgerStoreForTests();
  });

  it('uses memory when JOVIE_API_STATE=memory', () => {
    process.env.JOVIE_API_STATE = 'memory';
    expect(resolveWebLedgerStore()).toBeInstanceOf(MemoryLedgerStore);
  });

  it('prefers Redis when configured', () => {
    const redis = mockRedis();
    hoisted.getRedis.mockReturnValue(redis);
    const store = resolveWebLedgerStore();
    expect(store).toBeInstanceOf(RedisLedgerStore);
  });

  it('uses memory on Vercel without Redis', () => {
    process.env.VERCEL = '1';
    expect(resolveWebLedgerStore()).toBeInstanceOf(MemoryLedgerStore);
  });
});
