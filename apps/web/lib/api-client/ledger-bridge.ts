import 'server-only';

// api-budget: github-user-core 0/hr - ledger persistence only; no outbound provider HTTP here

import { randomUUID } from 'node:crypto';
import {
  defaultStateRoot,
  emptyLedger,
  FileLedgerStore,
  LEDGER_SCHEMA,
  type LedgerStore,
  LOCK_TIMEOUT_MS,
  MemoryLedgerStore,
  type ProviderLedger,
  pruneLedger,
} from '@jovie/api-client';
import type { Redis } from '@upstash/redis';

import { getRedis } from '@/lib/redis';

const DATA_KEY_PREFIX = 'jovie:api-ledger:data:';
const LOCK_KEY_PREFIX = 'jovie:api-ledger:lock:';
const LOCK_TTL_SEC = Math.ceil(LOCK_TIMEOUT_MS / 1000) + 10;

function valid(value: unknown, provider: string): value is ProviderLedger {
  return (
    !!value &&
    typeof value === 'object' &&
    (value as ProviderLedger).schema === LEDGER_SCHEMA &&
    (value as ProviderLedger).provider === provider &&
    typeof (value as ProviderLedger).credentials === 'object'
  );
}

function parseLedger(raw: unknown, provider: string): ProviderLedger | null {
  if (valid(raw, provider)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (valid(parsed, provider)) return parsed;
    } catch {
      // unreadable budget never blocks work
    }
  }
  return null;
}

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Shared api-client ledger on Upstash when Redis is configured; same JSON
 * contract as packages/api-client FileLedgerStore.
 */
export class RedisLedgerStore implements LedgerStore {
  unpersisted = 0;
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly now: () => number;
  private readonly lockTimeoutMs: number;

  constructor(
    private readonly redis: Redis,
    now: () => number = Date.now,
    options: { lockTimeoutMs?: number } = {}
  ) {
    this.now = now;
    this.lockTimeoutMs = options.lockTimeoutMs ?? LOCK_TIMEOUT_MS;
  }

  private dataKey(provider: string): string {
    return `${DATA_KEY_PREFIX}${provider}`;
  }

  private lockKey(provider: string): string {
    return `${LOCK_KEY_PREFIX}${provider}`;
  }

  async read(provider: string): Promise<ProviderLedger> {
    try {
      const raw = await this.redis.get(this.dataKey(provider));
      return parseLedger(raw, provider) ?? emptyLedger(provider);
    } catch {
      return emptyLedger(provider);
    }
  }

  transact<T>(provider: string, fn: (ledger: ProviderLedger) => T): Promise<T> {
    const run = (this.queues.get(provider) ?? Promise.resolve()).then(() =>
      this.transactLocked(provider, fn)
    );
    const tail = run.catch(() => undefined);
    this.queues.set(provider, tail);
    void tail.then(() => {
      if (this.queues.get(provider) === tail) this.queues.delete(provider);
    });
    return run;
  }

  private async transactLocked<T>(
    provider: string,
    fn: (ledger: ProviderLedger) => T
  ): Promise<T> {
    const token = await this.lock(provider);
    try {
      const ledger = await this.read(provider);
      const result = fn(ledger);
      if (token) {
        pruneLedger(ledger, this.now());
        await this.write(provider, ledger);
      }
      return result;
    } finally {
      if (token) await this.releaseLock(provider, token);
    }
  }

  private async write(provider: string, ledger: ProviderLedger): Promise<void> {
    await this.redis.set(this.dataKey(provider), JSON.stringify(ledger));
  }

  private async lock(provider: string): Promise<string | null> {
    const deadline = this.now() + this.lockTimeoutMs;
    const key = this.lockKey(provider);
    while (true) {
      const token = randomUUID();
      try {
        const acquired = await this.redis.set(key, token, {
          nx: true,
          ex: LOCK_TTL_SEC,
        });
        if (acquired === 'OK') return token;
      } catch {
        // fall through to timeout handling
      }
      if (this.now() > deadline) {
        this.unpersisted += 1;
        process.stderr.write(
          `${JSON.stringify({
            schema: 'jovie.api-client.lock/v1',
            lock: key,
            backend: 'redis',
            outcome: 'timeout-unpersisted',
            count: this.unpersisted,
          })}\n`
        );
        return null;
      }
      await sleep(5 + Math.floor(Math.random() * 20));
    }
  }

  private async releaseLock(provider: string, token: string): Promise<void> {
    const key = this.lockKey(provider);
    try {
      const held = await this.redis.get<string>(key);
      if (held === token) await this.redis.del(key);
    } catch {
      // lock expires via TTL
    }
  }
}

let cachedStore: LedgerStore | undefined;

export function resetWebLedgerStoreForTests(): void {
  cachedStore = undefined;
}

/**
 * Redis when Upstash/local Redis is available; file ledger on long-lived hosts;
 * in-memory on read-only/serverless hosts without Redis (matches api-client
 * defaultStore intent, but prefers Redis over per-instance memory on Vercel).
 */
export function resolveWebLedgerStore(
  env: NodeJS.ProcessEnv = process.env
): LedgerStore {
  if (env.JOVIE_API_STATE === 'memory') {
    return new MemoryLedgerStore();
  }
  const redis = getRedis();
  if (redis) {
    return new RedisLedgerStore(redis);
  }
  if (env.VERCEL) {
    return new MemoryLedgerStore();
  }
  return new FileLedgerStore(defaultStateRoot(env));
}

export function getWebLedgerStore(): LedgerStore {
  cachedStore ??= resolveWebLedgerStore();
  return cachedStore;
}
