import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  class BlobNotFoundError extends Error {}
  return {
    BlobNotFoundError,
    head: vi.fn(),
    del: vi.fn(),
    getRedis: vi.fn(),
    store: { kind: 'upstash' },
  };
});

vi.mock('@vercel/blob', () => ({
  BlobNotFoundError: h.BlobNotFoundError,
  head: h.head,
  del: h.del,
}));
vi.mock('@/lib/blob-config', () => ({ getBlobCommandOptions: () => ({}) }));
vi.mock('@/lib/env-server', () => ({ env: {} }));
vi.mock('@/lib/error-tracking', () => ({ captureWarning: vi.fn() }));
vi.mock('@/lib/redis', () => ({ getRedis: h.getRedis }));
vi.mock('@/lib/redis-store', () => ({
  redisStoreEnvFrom: (env: unknown) => env,
  selectRedisStore: () => h.store,
}));

import {
  runStoredSizeChecks,
  scheduleStoredSizeCheck,
} from './stored-size-check';

const LIMIT = 1000;
const NOW = new Date('2026-12-22T18:00:00.000Z');
const OPEN = NOW.getTime() + 60_000;
const EXPIRED_LONG_AGO = NOW.getTime() - 60 * 60_000;
const PATHNAME = 'jovie/files/account_video/user_1/uuid-walk.webm';

const queue = new Map<string, number>();
const redis = {
  zadd: vi.fn(async (_key: string, e: { score: number; member: string }) => {
    queue.set(e.member, e.score);
  }),
  zrange: vi.fn(async (_key: string, start: number, stop: number) =>
    [...queue.entries()]
      .sort((a, b) => a[1] - b[1])
      .slice(start, stop + 1)
      .flat()
  ),
  zrem: vi.fn(async (_key: string, ...members: string[]) => {
    for (const member of members) queue.delete(member);
  }),
};

function schedule(uploadExpiresAt: number, pathname = PATHNAME) {
  return scheduleStoredSizeCheck({
    pathname,
    maximumSizeInBytes: LIMIT,
    uploadExpiresAt,
  });
}

describe('stored size checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queue.clear();
    h.store.kind = 'upstash';
    h.getRedis.mockReturnValue(redis);
    h.head.mockImplementation(async (pathname: string) => ({
      pathname,
      size: LIMIT,
    }));
    h.del.mockResolvedValue(undefined);
  });

  it('keeps a file at the limit and rechecks until its URL expires', async () => {
    await schedule(OPEN);
    await expect(runStoredSizeChecks(NOW)).resolves.toEqual({
      checked: 1,
      removed: 0,
    });
    expect(h.head).toHaveBeenCalledWith(PATHNAME, {});
    expect(queue.size).toBe(1);

    await runStoredSizeChecks(new Date(OPEN + 60 * 60_000));
    expect(h.del).not.toHaveBeenCalled();
    expect(queue.size).toBe(0);
  });

  it('deletes a file over the limit and rechecks until its URL expires', async () => {
    h.head.mockResolvedValue({ pathname: PATHNAME, size: LIMIT + 1 });
    await schedule(OPEN);
    await expect(runStoredSizeChecks(NOW)).resolves.toEqual({
      checked: 1,
      removed: 1,
    });
    expect(h.del).toHaveBeenCalledWith(PATHNAME, {});
    expect(queue.size).toBe(1);

    await runStoredSizeChecks(new Date(OPEN + 60 * 60_000));
    expect(h.del).toHaveBeenCalledTimes(2);
    expect(queue.size).toBe(0);
  });

  it('waits for an unfinished upload, then drops it after expiry', async () => {
    h.head.mockRejectedValue(new h.BlobNotFoundError());
    await schedule(OPEN);
    await runStoredSizeChecks(NOW);
    expect(queue.size).toBe(1);
    await runStoredSizeChecks(new Date(OPEN + 60 * 60_000));
    expect(queue.size).toBe(0);
  });

  it.each([
    [
      'storage cannot be read',
      () => h.head.mockRejectedValueOnce(new Error('down')),
    ],
    [
      'the size is missing',
      () => h.head.mockResolvedValueOnce({ pathname: PATHNAME }),
    ],
    [
      'the delete fails',
      () => {
        h.head.mockResolvedValueOnce({ pathname: PATHNAME, size: LIMIT + 1 });
        h.del.mockRejectedValueOnce(new Error('down'));
      },
    ],
  ])('keeps the check and still runs the others when %s', async (_, fail) => {
    fail();
    await schedule(EXPIRED_LONG_AGO);
    await schedule(EXPIRED_LONG_AGO + 1, `${PATHNAME}-2`);
    await expect(runStoredSizeChecks(NOW)).rejects.toThrow(
      '1 stored size checks failed'
    );
    expect([...queue.keys()]).toEqual([`${LIMIT}:${PATHNAME}`]);
  });

  it('refuses to schedule when production Redis is unavailable', async () => {
    h.getRedis.mockReturnValue(null);
    await expect(schedule(OPEN)).rejects.toThrow(
      'stored-size-check-queue-unavailable'
    );
  });

  it('does nothing without a durable store', async () => {
    h.store.kind = 'memory';
    await schedule(OPEN);
    await expect(runStoredSizeChecks(NOW)).resolves.toEqual({
      checked: 0,
      removed: 0,
    });
    expect(h.getRedis).not.toHaveBeenCalled();
  });
});
