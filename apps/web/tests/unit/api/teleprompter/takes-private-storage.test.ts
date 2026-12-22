import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const blobApi = vi.hoisted(() => ({
  put: vi.fn(),
  del: vi.fn(),
  issueSignedToken: vi.fn(),
}));
const getVercelOidcToken = vi.hoisted(() => vi.fn());

vi.mock('@vercel/blob', async importOriginal => ({
  ...(await importOriginal<typeof import('@vercel/blob')>()),
  ...blobApi,
}));
vi.mock('@vercel/oidc', () => ({ getVercelOidcToken }));
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: async () => ({ userId: 'user_1', error: null }),
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
}));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));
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

import {
  GET as RESERVE,
  POST as SIGN,
} from '@/app/api/teleprompter/takes/upload-token/route';
import {
  getTakeBlobOptions,
  resetPrivateTakeStorageForTests,
} from '@/lib/teleprompter/takes/private-storage';
import { listTeleprompterTakes } from '@/lib/teleprompter/takes/server';
import { resetTeleprompterUploadIntentsForTests } from '@/lib/teleprompter/takes/upload-intents';

const ROUTE = 'https://jov.ie/api/teleprompter/takes/upload-token';
const PUBLIC_STORE_REFUSAL =
  'Vercel Blob: Cannot use private access on a public store. The store must be configured with private access.';

const reserve = () =>
  RESERVE(new NextRequest(`${ROUTE}?contentType=video%2Fwebm`));

const sign = (intent: { uploadIntentId: string; pathname: string }) =>
  SIGN(
    new NextRequest(`${ROUTE}?uploadIntentId=${intent.uploadIntentId}`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'blob.generate-presigned-url',
        payload: {
          pathname: intent.pathname,
          clientPayload: null,
          multipart: false,
        },
      }),
    })
  );

const storeAnswers = (access: 'private' | 'public') =>
  blobApi.put.mockImplementation(async (pathname: string) => ({
    pathname,
    url: `https://takes.${access}.blob.vercel-storage.com/${pathname}`,
  }));

describe('private storage for takes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPrivateTakeStorageForTests();
    resetTeleprompterUploadIntentsForTests();
    vi.stubEnv('VERCEL_ENV', '');
    // The shared public store is always set up; takes must never use it.
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'shared-public-token');
    vi.stubEnv('BLOB_STORE_ID', 'store_shared_public');
    vi.stubEnv('BLOB_WEBHOOK_PUBLIC_KEY', 'shared-webhook-key');
    vi.stubEnv('TELEPROMPTER_BLOB_READ_WRITE_TOKEN', '');
    vi.stubEnv('TELEPROMPTER_BLOB_STORE_ID', 'store_takes');
    vi.stubEnv('TELEPROMPTER_BLOB_WEBHOOK_PUBLIC_KEY', 'takes-webhook-key');
    getVercelOidcToken.mockResolvedValue('oidc-token');
    storeAnswers('private');
    blobApi.issueSignedToken.mockImplementation(async options => {
      const validUntil = Date.now() + 60 * 60 * 1000;
      const scope = JSON.stringify({ ...options, validUntil });
      return {
        delegationToken: `${Buffer.from(scope).toString('base64url')}.sig`,
        clientSigningToken: 'client-signing-token',
        validUntil,
      };
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('signs an upload into the takes store once it proves private', async () => {
    const reserved = await reserve();
    expect(reserved.status).toBe(200);
    expect((await sign(await reserved.json())).status).toBe(200);

    const takesStore = { oidcToken: 'oidc-token', storeId: 'store_takes' };
    expect(blobApi.put).toHaveBeenCalledTimes(1);
    expect(blobApi.put).toHaveBeenCalledWith(
      expect.not.stringContaining('/takes/'),
      expect.any(String),
      expect.objectContaining({ access: 'private', ...takesStore })
    );
    expect(blobApi.issueSignedToken).toHaveBeenCalledWith(
      expect.objectContaining(takesStore)
    );
  });

  it.each([
    'TELEPROMPTER_BLOB_STORE_ID',
    'TELEPROMPTER_BLOB_WEBHOOK_PUBLIC_KEY',
  ])('issues no upload URL when %s is missing', async key => {
    const intent = await (await reserve()).json();
    vi.stubEnv(key, '');
    resetPrivateTakeStorageForTests();
    blobApi.put.mockClear();

    for (const refused of [await reserve(), await sign(intent)]) {
      expect(refused.status).toBe(500);
      expect(await refused.json()).toEqual({
        error: 'take-private-storage-not-configured',
      });
    }
    expect(blobApi.put).not.toHaveBeenCalled();
    expect(blobApi.issueSignedToken).not.toHaveBeenCalled();
  });

  it.each([
    [
      'refuses private files',
      'take-private-storage-unverified',
      () => blobApi.put.mockRejectedValue(new Error(PUBLIC_STORE_REFUSAL)),
    ],
    [
      'answers with a public address',
      'take-private-storage-not-private',
      () => storeAnswers('public'),
    ],
  ])('issues no upload URL when the store %s', async (_, error, arrange) => {
    const intent = await (await reserve()).json();
    resetPrivateTakeStorageForTests();
    arrange();

    for (const refused of [await reserve(), await sign(intent)]) {
      expect(refused.status).toBe(500);
      expect(await refused.json()).toEqual({ error });
    }
    expect(blobApi.issueSignedToken).not.toHaveBeenCalled();

    // The refusal did not use up the intent.
    storeAnswers('private');
    expect((await sign(intent)).status).toBe(200);
  });

  it('refuses instead of using the shared store when OIDC is unavailable', async () => {
    getVercelOidcToken.mockRejectedValue(new Error('no oidc'));
    await expect(getTakeBlobOptions()).rejects.toMatchObject({
      code: 'take-private-storage-auth-unavailable',
    });
    expect((await reserve()).status).toBe(500);
    expect(blobApi.put).not.toHaveBeenCalled();
  });

  it('lists nothing, rather than failing, before the store is set up', async () => {
    vi.stubEnv('TELEPROMPTER_BLOB_STORE_ID', '');
    await expect(listTeleprompterTakes('user_1')).resolves.toEqual([]);
  });
});
