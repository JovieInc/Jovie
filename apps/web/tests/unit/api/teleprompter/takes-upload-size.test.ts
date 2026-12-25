import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => {
  const files = new Map<string, { size: number | null }>();
  const uploads = new Map<string, number[]>();
  return {
    files,
    uploads,
    readTakeStoredSize: vi.fn(async (key: string) => files.get(key) ?? null),
    deleteTakeObjects: vi.fn(async (keys: readonly string[]) => {
      for (const key of keys) files.delete(key);
    }),
    putTakeRecord: vi.fn(async (key: string, json: string) => {
      files.set(key, { size: json.length });
    }),
    readTakeRecord: vi.fn(async () => null),
    listTakeUploadParts: vi.fn(async (key: string) => {
      const sizes = uploads.get(key);
      return (
        sizes?.map((size, index) => ({
          partNumber: index + 1,
          etag: `e${index}`,
          size,
        })) ?? null
      );
    }),
    completeTakeUpload: vi.fn(
      async (key: string, _id: string, parts: readonly { size: number }[]) => {
        files.set(key, { size: parts.reduce((sum, p) => sum + p.size, 0) });
        return uploads.delete(key);
      }
    ),
    abortTakeUpload: vi.fn(async (key: string) => {
      uploads.delete(key);
    }),
    TakeStorageError: class extends Error {},
    createTakeUpload: vi.fn(async () => 'upload-1'),
    signTakePartUploads: vi.fn(async () => ['https://takes.test/part-1']),
    isTakeStorageConfigured: () => true,
    requireTakeStorage: () => ({}),
  };
});
const captureWarning = vi.hoisted(() => vi.fn());
const intents = vi.hoisted(() => ({ clear: () => {} }));

vi.mock('@/lib/teleprompter/takes/storage', () => storage);
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: async () => ({ userId: 'user_1', error: null }),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning,
}));
vi.mock('@/lib/rate-limit', () => {
  const allow = { limit: async () => ({ success: true }) };
  return {
    createRateLimitHeaders: () => ({}),
    getClientIP: () => '203.0.113.10',
    rateLimitDenialStatus: () => 429,
    teleprompterUploadUserLimiter: allow,
    teleprompterUploadIpLimiter: allow,
  };
});
vi.mock('@/lib/rate-limit/user-cost-limiters', () => ({
  limitUserOr429: async () => null,
  userUploadsLimiter: {},
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => ({}) }));
vi.mock('@/lib/redis-store', () => ({
  redisStoreEnvFrom: () => ({}),
  selectRedisStore: () => ({ kind: 'redis' }),
}));
vi.mock(
  '@/lib/teleprompter/takes/upload-intent-store',
  async importOriginal => {
    const original =
      await importOriginal<
        typeof import('@/lib/teleprompter/takes/upload-intent-store')
      >();
    const shared = new original.MemoryTeleprompterUploadIntentStore();
    intents.clear = () => shared.clear();
    return {
      ...original,
      RedisTeleprompterUploadIntentStore: function SharedStore() {
        return shared;
      },
    };
  }
);

import { GET, POST } from '@/app/api/teleprompter/takes/upload-token/route';
import { TELEPROMPTER_TAKE_MAX_BYTES } from '@/lib/teleprompter/takes/contract';
import { saveTeleprompterTake } from '@/lib/teleprompter/takes/server';

const TOKEN_URL = 'https://jov.ie/api/teleprompter/takes/upload-token';
const PART = 100 * 1024 * 1024;

interface IssuedUpload {
  readonly uploadIntentId: string;
  readonly takeId: string;
  readonly pathname: string;
}

async function issueUpload(): Promise<IssuedUpload> {
  const created = await GET(
    new NextRequest(`${TOKEN_URL}?contentType=video%2Fwebm`)
  );
  const intent = (await created.json()) as IssuedUpload;
  const issued = await POST(
    new NextRequest(`${TOKEN_URL}?uploadIntentId=${intent.uploadIntentId}`, {
      method: 'POST',
      body: JSON.stringify({ pathname: intent.pathname, byteSize: 1024 }),
    })
  );
  expect(issued.status).toBe(200);
  return intent;
}

function save(upload: IssuedUpload, byteSize: number) {
  return saveTeleprompterTake('user_1', {
    uploadIntentId: upload.uploadIntentId,
    takeId: upload.takeId,
    contentType: 'video/webm',
    byteSize,
    durationMs: 5000,
    takeNumber: 1,
    title: 'Intro',
    kind: 'promo',
    source: 'script',
  });
}

describe('teleprompter take upload size', () => {
  let upload: IssuedUpload;

  beforeEach(async () => {
    vi.clearAllMocks();
    storage.files.clear();
    storage.uploads.clear();
    intents.clear();
    upload = await issueUpload();
  });

  it('never saves an upload that is larger than it declared', async () => {
    storage.uploads.set(upload.pathname, [TELEPROMPTER_TAKE_MAX_BYTES, 1]);

    await expect(save(upload, 1024)).rejects.toMatchObject({
      code: 'take-video-too-large',
      status: 413,
    });
    expect(storage.completeTakeUpload).not.toHaveBeenCalled();
    expect(storage.uploads.size).toBe(0);
    expect(storage.files.size).toBe(0);
    expect(captureWarning).toHaveBeenCalledTimes(1);
  });

  it('keeps and saves a valid upload of exactly the limit', async () => {
    storage.uploads.set(upload.pathname, [
      ...Array.from({ length: 7 }, () => PART),
      PART / 2,
    ]);

    const record = await save(upload, TELEPROMPTER_TAKE_MAX_BYTES);
    expect(record.byteSize).toBe(TELEPROMPTER_TAKE_MAX_BYTES);
    expect(storage.files.get(upload.pathname)).toEqual({
      size: TELEPROMPTER_TAKE_MAX_BYTES,
    });
    expect(storage.deleteTakeObjects).not.toHaveBeenCalled();
  });

  it('saves nothing when the size is unknown', async () => {
    storage.files.set(upload.pathname, { size: null });
    await expect(save(upload, 1024)).rejects.toMatchObject({
      code: 'take-video-size-unconfirmed',
    });

    storage.readTakeStoredSize.mockRejectedValueOnce(
      new Error('storage unavailable')
    );
    await expect(save(upload, 1024)).rejects.toMatchObject({
      code: 'take-video-read-failed',
    });
    expect(storage.deleteTakeObjects).not.toHaveBeenCalled();
    expect(storage.putTakeRecord).not.toHaveBeenCalled();
  });
});
