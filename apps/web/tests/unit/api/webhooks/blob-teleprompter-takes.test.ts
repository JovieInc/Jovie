import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const blobApi = vi.hoisted(() => {
  class BlobNotFoundError extends Error {}
  const files = new Map<string, { size: number; body: string }>();
  return {
    files,
    BlobNotFoundError,
    head: vi.fn(async (pathname: string) => {
      const file = files.get(pathname);
      if (!file) throw new BlobNotFoundError('not found');
      return { pathname, size: file.size };
    }),
    del: vi.fn(async (target: string | string[]) => {
      for (const pathname of [target].flat()) files.delete(pathname);
    }),
    put: vi.fn(async (pathname: string, body: string) => {
      files.set(pathname, { size: body.length, body });
      return {
        pathname,
        url: `https://takes.private.blob.vercel-storage.com/${pathname}`,
      };
    }),
    get: vi.fn(async () => null),
    list: vi.fn(async () => ({ blobs: [], hasMore: false })),
    issueSignedToken: vi.fn(async (options: Record<string, unknown>) => {
      const validUntil = Date.now() + 60 * 60 * 1000;
      const scope = JSON.stringify({ ...options, storeId: 'test', validUntil });
      return {
        delegationToken: `${Buffer.from(scope).toString('base64url')}.sig`,
        clientSigningToken: 'client-signing-token',
        validUntil,
      };
    }),
  };
});
const captureWarning = vi.hoisted(() => vi.fn());
const intents = vi.hoisted(() => ({ clear: () => {} }));

vi.mock('@vercel/blob', () => blobApi);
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
import { POST as COMPLETED } from '@/app/api/webhooks/blob/teleprompter-takes/route';
import { TELEPROMPTER_TAKE_MAX_BYTES } from '@/lib/teleprompter/takes/contract';
import { saveTeleprompterTake } from '@/lib/teleprompter/takes/server';

const TOKEN_URL = 'https://jov.ie/api/teleprompter/takes/upload-token';
const PART = 100 * 1024 * 1024;
const providerKeys = generateKeyPairSync('ed25519');

interface IssuedUpload {
  readonly uploadIntentId: string;
  readonly takeId: string;
  readonly pathname: string;
  readonly params: Record<string, string>;
}

async function issueUpload(): Promise<IssuedUpload> {
  const created = await GET(
    new NextRequest(`${TOKEN_URL}?contentType=video%2Fwebm`)
  );
  const intent = (await created.json()) as Omit<IssuedUpload, 'params'>;
  const issued = await POST(
    new NextRequest(`${TOKEN_URL}?uploadIntentId=${intent.uploadIntentId}`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'blob.generate-presigned-url',
        payload: {
          pathname: intent.pathname,
          clientPayload: null,
          multipart: true,
        },
      }),
    })
  );
  expect(issued.status).toBe(200);
  const { presignedUrlPayload } = await issued.json();
  return { ...intent, params: presignedUrlPayload.params };
}

function storeParts(upload: IssuedUpload, parts: readonly number[]) {
  const size = parts.reduce((total, part) => total + part, 0);
  blobApi.files.set(upload.pathname, { size, body: '' });
}

function completion(
  upload: IssuedUpload,
  {
    pathname = upload.pathname,
    key = providerKeys.privateKey,
  }: { pathname?: string; key?: KeyObject | null } = {}
): NextRequest {
  const body = JSON.stringify({
    type: 'blob.upload-completed',
    payload: {
      blob: { pathname, url: `https://blob.test/${pathname}`, etag: 'e' },
      tokenPayload: upload.params['vercel-blob-callback-token-payload'],
    },
  });
  const callbackUrl = upload.params['vercel-blob-callback-url'];
  if (!callbackUrl) throw new Error('upload has no completion callback');
  return new NextRequest(callbackUrl, {
    method: 'POST',
    headers: key
      ? {
          'x-vercel-signature': sign(null, Buffer.from(body), key).toString(
            'hex'
          ),
        }
      : {},
    body,
  });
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

describe('teleprompter take upload completion', () => {
  let upload: IssuedUpload;

  beforeEach(async () => {
    vi.clearAllMocks();
    blobApi.files.clear();
    intents.clear();
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('TELEPROMPTER_BLOB_READ_WRITE_TOKEN', 'takes-store-token');
    vi.stubEnv(
      'TELEPROMPTER_BLOB_WEBHOOK_PUBLIC_KEY',
      providerKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    );
    upload = await issueUpload();
  });

  it('signs a completion callback into every upload URL', () => {
    const callback = new URL(upload.params['vercel-blob-callback-url'] ?? '');
    expect(callback.pathname).toBe('/api/webhooks/blob/teleprompter-takes');
    expect(
      JSON.parse(upload.params['vercel-blob-callback-token-payload'] ?? '')
    ).toEqual({ uploadIntentId: upload.uploadIntentId });
  });

  it('removes an upload whose parts add up to more than the limit', async () => {
    storeParts(
      upload,
      Array.from({ length: 9 }, () => PART)
    );

    expect((await COMPLETED(completion(upload))).status).toBe(200);
    expect(blobApi.files.has(upload.pathname)).toBe(false);
    expect(captureWarning).toHaveBeenCalledTimes(1);

    const repeat = await COMPLETED(completion(upload));
    expect(repeat.status).toBe(200);
    expect(blobApi.del).toHaveBeenCalledTimes(1);
  });

  it('never saves an upload that is larger than it declared', async () => {
    storeParts(upload, [TELEPROMPTER_TAKE_MAX_BYTES, 1]);

    await expect(save(upload, 1024)).rejects.toMatchObject({
      code: 'take-video-too-large',
      status: 413,
    });
    expect(blobApi.files.size).toBe(0);
    expect(blobApi.put).not.toHaveBeenCalled();
  });

  it('keeps and saves a valid upload of exactly the limit', async () => {
    storeParts(upload, [...Array.from({ length: 7 }, () => PART), PART / 2]);

    expect((await COMPLETED(completion(upload))).status).toBe(200);
    expect(blobApi.del).not.toHaveBeenCalled();
    const record = await save(upload, TELEPROMPTER_TAKE_MAX_BYTES);
    expect(record.byteSize).toBe(TELEPROMPTER_TAKE_MAX_BYTES);
  });

  it('does nothing unless the provider signed the callback', async () => {
    storeParts(upload, [TELEPROMPTER_TAKE_MAX_BYTES, 1]);
    const other = generateKeyPairSync('ed25519').privateKey;

    for (const key of [null, other]) {
      const response = await COMPLETED(completion(upload, { key }));
      expect(response.status).toBe(401);
    }
    expect(blobApi.head).not.toHaveBeenCalled();
    expect(blobApi.files.has(upload.pathname)).toBe(true);
  });

  it('only touches the file its upload was issued for', async () => {
    const pathname = 'jovie/teleprompter/takes/user_2/other.webm';
    storeParts({ ...upload, pathname }, [TELEPROMPTER_TAKE_MAX_BYTES, 1]);

    const response = await COMPLETED(completion(upload, { pathname }));
    expect(response.status).toBe(200);
    expect(blobApi.del).not.toHaveBeenCalled();
    expect(blobApi.files.has(pathname)).toBe(true);
  });

  it('asks for a retry, and saves nothing, when the size is unknown', async () => {
    storeParts(upload, [Number.NaN]);
    expect((await COMPLETED(completion(upload))).status).toBe(500);
    await expect(save(upload, 1024)).rejects.toMatchObject({
      code: 'take-video-size-unconfirmed',
    });

    blobApi.head.mockRejectedValueOnce(new Error('storage unavailable'));
    expect((await COMPLETED(completion(upload))).status).toBe(500);
    expect(blobApi.del).not.toHaveBeenCalled();
    expect(blobApi.put).not.toHaveBeenCalled();
  });

  it('refuses any other request type', async () => {
    const response = await COMPLETED(
      new NextRequest('https://jov.ie/api/webhooks/blob/teleprompter-takes', {
        method: 'POST',
        body: JSON.stringify({
          type: 'blob.generate-presigned-url',
          payload: { pathname: upload.pathname },
        }),
      })
    );
    expect(response.status).toBe(400);
  });
});
