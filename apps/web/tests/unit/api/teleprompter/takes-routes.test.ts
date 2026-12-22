import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  listTeleprompterTakes: vi.fn(),
  saveTeleprompterTake: vi.fn(),
  setTeleprompterTakeKept: vi.fn(),
  deleteTeleprompterTake: vi.fn(),
  openTeleprompterTakeMedia: vi.fn(),
  handleUploadPresigned: vi.fn(),
  issueBlobPutUploadToken: vi.fn(),
  createTeleprompterUploadIntent: vi.fn(),
  issueTeleprompterUploadIntent: vi.fn(),
  bindTeleprompterUploadTokenExpiry: vi.fn(),
  teleprompterUploadUserLimit: vi.fn(),
  teleprompterUploadIpLimit: vi.fn(),
  requirePrivateTakeStorage: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: mocks.requireAuth }));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/lib/blob-presigned', () => ({
  issueBlobPutUploadToken: mocks.issueBlobPutUploadToken,
}));
vi.mock('@/lib/rate-limit', () => ({
  createRateLimitHeaders: () => ({}),
  getClientIP: () => '203.0.113.10',
  rateLimitDenialStatus: (result: { unavailable?: boolean }) =>
    result.unavailable ? 503 : 429,
  teleprompterUploadUserLimiter: {
    limit: mocks.teleprompterUploadUserLimit,
  },
  teleprompterUploadIpLimiter: {
    limit: mocks.teleprompterUploadIpLimit,
  },
}));
vi.mock('@/lib/teleprompter/takes/upload-intents', () => ({
  bindTeleprompterUploadTokenExpiry: mocks.bindTeleprompterUploadTokenExpiry,
  createTeleprompterUploadIntent: mocks.createTeleprompterUploadIntent,
  issueTeleprompterUploadIntent: mocks.issueTeleprompterUploadIntent,
  teleprompterUploadIdentityKey: (value: string) => `hashed:${value}`,
}));
vi.mock('@/lib/teleprompter/takes/private-storage', () => ({
  getTakeWebhookPublicKey: () => 'takes-webhook-key',
  requirePrivateTakeStorage: mocks.requirePrivateTakeStorage,
}));
vi.mock('@vercel/blob/client', () => ({
  handleUploadPresigned: mocks.handleUploadPresigned,
}));
vi.mock('@/lib/teleprompter/takes/server', () => {
  class TeleprompterTakeError extends Error {
    constructor(
      readonly code: string,
      readonly status: number
    ) {
      super(code);
    }
  }
  return {
    TeleprompterTakeError,
    listTeleprompterTakes: mocks.listTeleprompterTakes,
    saveTeleprompterTake: mocks.saveTeleprompterTake,
    setTeleprompterTakeKept: mocks.setTeleprompterTakeKept,
    deleteTeleprompterTake: mocks.deleteTeleprompterTake,
    openTeleprompterTakeMedia: mocks.openTeleprompterTakeMedia,
  };
});

import { GET as GET_MEDIA } from '@/app/api/teleprompter/takes/[takeId]/media/route';
import { DELETE, PATCH } from '@/app/api/teleprompter/takes/[takeId]/route';
import { GET, POST } from '@/app/api/teleprompter/takes/route';
import {
  GET as GET_PATH,
  POST as POST_TOKEN,
} from '@/app/api/teleprompter/takes/upload-token/route';
import { TeleprompterTakeError } from '@/lib/teleprompter/takes/server';

const TAKE_ID = '0b1e2c3d-4f50-4a6b-8c7d-9e0f1a2b3c4d';
const UPLOAD_INTENT_ID = 'f17afbe2-c519-4d92-8816-691b35f5e782';
const record = {
  schemaVersion: 1,
  takeId: TAKE_ID,
  videoPathname: `jovie/teleprompter/takes/user_1/${TAKE_ID}.webm`,
  uploadIntentId: UPLOAD_INTENT_ID,
  contentType: 'video/webm',
  byteSize: 1024,
  durationMs: 5000,
  takeNumber: 1,
  title: 'Intro',
  kind: 'promo',
  source: 'script',
  kept: false,
  createdAt: '2026-11-08T00:00:00.000Z',
  updatedAt: '2026-11-08T00:00:00.000Z',
};
const params = { params: Promise.resolve({ takeId: TAKE_ID }) };
const listRequest = new NextRequest('https://jov.ie/api/teleprompter/takes');

function jsonRequest(method: string, body: unknown) {
  return new NextRequest('https://jov.ie/api/teleprompter/takes', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('teleprompter take routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuth.mockResolvedValue({ userId: 'user_1', error: null });
    const allowed = {
      success: true,
      limit: 30,
      remaining: 29,
      reset: new Date('2026-11-08T01:00:00.000Z'),
    };
    mocks.teleprompterUploadUserLimit.mockResolvedValue(allowed);
    mocks.teleprompterUploadIpLimit.mockResolvedValue(allowed);
    mocks.createTeleprompterUploadIntent.mockResolvedValue({
      uploadIntentId: UPLOAD_INTENT_ID,
      takeId: TAKE_ID,
      pathname: record.videoPathname,
      expiresAt: '2026-11-08T02:00:00.000Z',
    });
    mocks.issueTeleprompterUploadIntent.mockResolvedValue('video/webm');
    mocks.bindTeleprompterUploadTokenExpiry.mockResolvedValue(undefined);
    mocks.requirePrivateTakeStorage.mockResolvedValue({
      token: 'takes-store-token',
    });
  });

  it('returns the auth error before touching storage', async () => {
    mocks.requireAuth.mockImplementation(async () => ({
      userId: null,
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    }));
    const denied = await GET(listRequest);
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ error: 'Unauthorized' });
    expect((await DELETE(jsonRequest('DELETE', {}), params)).status).toBe(401);
    expect(mocks.listTeleprompterTakes).not.toHaveBeenCalled();
  });

  it('lists the owner takes as summaries without blob paths', async () => {
    mocks.listTeleprompterTakes.mockResolvedValue([record]);

    const response = await GET(listRequest);
    const body = await response.json();

    expect(mocks.listTeleprompterTakes).toHaveBeenCalledWith('user_1');
    expect(body.takes[0]).toMatchObject({
      takeId: TAKE_ID,
      mediaUrl: `/api/teleprompter/takes/${TAKE_ID}/media`,
    });
    expect(body.takes[0].videoPathname).toBeUndefined();
  });

  it('maps a take error to its status and an unknown error to 500', async () => {
    mocks.listTeleprompterTakes.mockRejectedValueOnce(
      new TeleprompterTakeError('take-not-found', 404)
    );
    const known = await GET(listRequest);
    expect(known.status).toBe(404);
    expect(await known.json()).toEqual({ error: 'take-not-found' });

    mocks.listTeleprompterTakes.mockRejectedValueOnce(new Error('blob down'));
    const unknown = await GET(listRequest);
    expect(unknown.status).toBe(500);
    expect(mocks.captureError).toHaveBeenCalled();
  });

  it('saves a valid take and rejects bad JSON or an invalid body', async () => {
    mocks.saveTeleprompterTake.mockResolvedValue(record);
    const valid = {
      uploadIntentId: UPLOAD_INTENT_ID,
      takeId: TAKE_ID,
      contentType: 'video/webm',
      byteSize: 1024,
      durationMs: 5000,
      takeNumber: 1,
      title: 'Intro',
      kind: 'promo',
      source: 'script',
    };

    expect((await POST(jsonRequest('POST', valid))).status).toBe(201);
    expect(mocks.saveTeleprompterTake).toHaveBeenCalledWith(
      'user_1',
      expect.objectContaining({ takeId: TAKE_ID })
    );
    expect((await POST(jsonRequest('POST', '{nope'))).status).toBe(400);
    expect((await POST(jsonRequest('POST', { takeId: 'x' }))).status).toBe(422);

    mocks.saveTeleprompterTake.mockRejectedValueOnce(new Error('write failed'));
    expect((await POST(jsonRequest('POST', valid))).status).toBe(500);
  });

  it('keeps, rejects and deletes a take by id', async () => {
    mocks.setTeleprompterTakeKept.mockResolvedValue({ ...record, kept: true });

    const kept = await PATCH(jsonRequest('PATCH', { kept: true }), params);
    expect((await kept.json()).take.kept).toBe(true);
    expect(mocks.setTeleprompterTakeKept).toHaveBeenCalledWith(
      'user_1',
      TAKE_ID,
      true
    );
    expect((await PATCH(jsonRequest('PATCH', '{'), params)).status).toBe(400);
    expect(
      (await PATCH(jsonRequest('PATCH', { kept: 'yes' }), params)).status
    ).toBe(422);
    mocks.setTeleprompterTakeKept.mockRejectedValueOnce(
      new TeleprompterTakeError('take-not-found', 404)
    );
    expect(
      (await PATCH(jsonRequest('PATCH', { kept: false }), params)).status
    ).toBe(404);

    mocks.deleteTeleprompterTake.mockResolvedValue(undefined);
    const deleted = await DELETE(jsonRequest('DELETE', {}), params);
    expect(await deleted.json()).toEqual({ ok: true });
    mocks.deleteTeleprompterTake.mockRejectedValueOnce(new Error('nope'));
    expect((await DELETE(jsonRequest('DELETE', {}), params)).status).toBe(500);
  });

  it('streams media privately and passes a range through as 206', async () => {
    mocks.openTeleprompterTakeMedia.mockResolvedValue({
      stream: new ReadableStream(),
      blob: { contentType: 'video/webm', etag: '"e1"' },
      headers: new Headers({
        'accept-ranges': 'bytes',
        'content-length': '10',
        'content-range': 'bytes 0-9/100',
      }),
    });

    const response = await GET_MEDIA(
      new NextRequest('https://jov.ie/x', { headers: { range: 'bytes=0-9' } }),
      params
    );

    expect(mocks.openTeleprompterTakeMedia).toHaveBeenCalledWith(
      'user_1',
      TAKE_ID,
      'bytes=0-9'
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-range')).toBe('bytes 0-9/100');

    mocks.openTeleprompterTakeMedia.mockRejectedValueOnce(
      new TeleprompterTakeError('take-media-unavailable', 404)
    );
    expect(
      (await GET_MEDIA(new NextRequest('https://jov.ie/x'), params)).status
    ).toBe(404);
  });

  it('signs uploads only for the owner path', async () => {
    mocks.issueBlobPutUploadToken.mockResolvedValue({
      token: { validUntil: 1_800_000 },
      urlOptions: {},
    });
    mocks.handleUploadPresigned.mockImplementation(
      async ({
        getSignedToken,
        body,
      }: {
        getSignedToken: (pathname: string) => Promise<unknown>;
        body: { pathname: string };
      }) => ({ token: await getSignedToken(body.pathname) })
    );
    const tokenRequest = (pathname: string, intentId = UPLOAD_INTENT_ID) =>
      new NextRequest(
        `https://jov.ie/api/teleprompter/takes/upload-token?uploadIntentId=${intentId}`,
        {
          method: 'POST',
          body: JSON.stringify({ pathname }),
        }
      );

    const owned = await POST_TOKEN(tokenRequest(record.videoPathname));
    expect(await owned.json()).toMatchObject({
      token: { token: { validUntil: 1_800_000 } },
    });
    expect(mocks.issueBlobPutUploadToken).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: record.videoPathname,
        allowedContentTypes: ['video/webm'],
        storage: { token: 'takes-store-token' },
      })
    );
    expect(mocks.issueTeleprompterUploadIntent).toHaveBeenCalledWith({
      ownerId: 'user_1',
      uploadIntentId: UPLOAD_INTENT_ID,
      pathname: record.videoPathname,
    });
    expect(mocks.bindTeleprompterUploadTokenExpiry).toHaveBeenCalledWith({
      ownerId: 'user_1',
      uploadIntentId: UPLOAD_INTENT_ID,
      tokenValidUntil: 1_800_000,
    });

    const foreign = await POST_TOKEN(
      tokenRequest(`jovie/teleprompter/takes/user_2/${TAKE_ID}.webm`)
    );
    expect(foreign.status).toBe(422);
    expect(await foreign.json()).toEqual({ error: 'invalid-take-path' });
  });

  it('creates a server-named upload intent for the signed-in app user', async () => {
    const pathRequest = (query: string) =>
      new NextRequest(
        `https://jov.ie/api/teleprompter/takes/upload-token?${query}`
      );

    const ok = await GET_PATH(pathRequest('contentType=video%2Fwebm'));
    expect(ok.status).toBe(200);
    const { pathname, uploadIntentId } = await ok.json();
    expect(pathname).toBe(`jovie/teleprompter/takes/user_1/${TAKE_ID}.webm`);
    expect(uploadIntentId).toBe(UPLOAD_INTENT_ID);
    expect(mocks.createTeleprompterUploadIntent).toHaveBeenCalledWith({
      ownerId: 'user_1',
      contentType: 'video/webm',
    });
    // The path it names is one the token route will sign.
    mocks.issueBlobPutUploadToken.mockResolvedValue({
      token: { validUntil: 1_800_000 },
      urlOptions: {},
    });
    mocks.handleUploadPresigned.mockImplementation(
      async ({
        getSignedToken,
      }: {
        getSignedToken: (pathname: string) => Promise<unknown>;
      }) => ({ token: await getSignedToken(pathname) })
    );
    const signed = await POST_TOKEN(
      new NextRequest(
        `https://jov.ie/api/teleprompter/takes/upload-token?uploadIntentId=${UPLOAD_INTENT_ID}`,
        { method: 'POST', body: JSON.stringify({ pathname }) }
      )
    );
    expect(signed.status).toBe(200);

    expect(
      (await GET_PATH(pathRequest(`takeId=${TAKE_ID}&contentType=image%2Fpng`)))
        .status
    ).toBe(422);
  });

  it('fails closed when either upload issuance limiter denies', async () => {
    mocks.teleprompterUploadIpLimit.mockResolvedValueOnce({
      success: false,
      unavailable: false,
      limit: 100,
      remaining: 0,
      reset: new Date('2026-11-08T01:00:00.000Z'),
    });
    const denied = await GET_PATH(
      new NextRequest(
        'https://jov.ie/api/teleprompter/takes/upload-token?contentType=video%2Fwebm'
      )
    );
    expect(denied.status).toBe(429);
    expect(mocks.createTeleprompterUploadIntent).not.toHaveBeenCalled();

    mocks.teleprompterUploadUserLimit.mockResolvedValueOnce({
      success: false,
      unavailable: true,
      limit: 30,
      remaining: 0,
      reset: new Date('2026-11-08T01:00:00.000Z'),
    });
    const unavailable = await GET_PATH(
      new NextRequest(
        'https://jov.ie/api/teleprompter/takes/upload-token?contentType=video%2Fwebm'
      )
    );
    expect(unavailable.status).toBe(503);
  });
});
