import { beforeEach, describe, expect, it, vi } from 'vitest';

const { delMock, requirePrivateTakeStorage, isTakeStorageConfigured } =
  vi.hoisted(() => ({
    delMock: vi.fn(),
    requirePrivateTakeStorage: vi.fn(),
    isTakeStorageConfigured: vi.fn(),
  }));

vi.mock('@vercel/blob', () => ({ del: delMock }));
vi.mock('./private-storage', () => ({
  getTakeBlobOptions: async () => ({ token: 'test-token' }),
  isTakeStorageConfigured,
  requirePrivateTakeStorage,
}));

import {
  TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
  TELEPROMPTER_TAKE_TOKEN_EXPIRY_GRACE_MS,
  TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS,
  teleprompterTakeMetadataPath,
} from './contract';
import { TeleprompterTakeError } from './errors';
import {
  bindTeleprompterUploadTokenExpiry,
  cleanupExpiredTeleprompterUploadIntents,
  consumeTeleprompterUploadIntent,
  createTeleprompterUploadIntent,
  issueTeleprompterUploadIntent,
  loadTeleprompterUploadIntentForSave,
  markTeleprompterUploadStored,
  releaseTeleprompterUploadIntent,
  resetTeleprompterUploadIntentsForTests,
  teleprompterUploadIdentityKey,
} from './upload-intents';

const OWNER = 'user_owner';
const OTHER_OWNER = 'user_other';
const NOW = new Date('2026-12-01T12:00:00.000Z');

function later(ms: number): Date {
  return new Date(NOW.getTime() + ms);
}

async function rejectsWithCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught
  );
  expect(error).toBeInstanceOf(TeleprompterTakeError);
  expect((error as TeleprompterTakeError).message).toContain(code);
  return error as TeleprompterTakeError;
}

async function issuedIntent() {
  const intent = await createTeleprompterUploadIntent({
    ownerId: OWNER,
    contentType: 'video/webm',
    now: NOW,
  });
  await issueTeleprompterUploadIntent({
    ownerId: OWNER,
    uploadIntentId: intent.uploadIntentId,
    pathname: intent.pathname,
    now: NOW,
  });
  return intent;
}

describe('teleprompter upload intents', () => {
  beforeEach(() => {
    resetTeleprompterUploadIntentsForTests();
    delMock.mockReset();
    delMock.mockResolvedValue(undefined);
    requirePrivateTakeStorage.mockReset();
    requirePrivateTakeStorage.mockResolvedValue({ token: 'test-token' });
    isTakeStorageConfigured.mockReset();
    isTakeStorageConfigured.mockReturnValue(true);
  });

  it('refuses a reservation before spending quota when takes have no private store', async () => {
    requirePrivateTakeStorage.mockRejectedValueOnce(
      new TeleprompterTakeError('take-private-storage-not-configured', 503)
    );
    await rejectsWithCode(
      createTeleprompterUploadIntent({
        ownerId: OWNER,
        contentType: 'video/webm',
        now: NOW,
      }),
      'take-private-storage-not-configured'
    );
    // Every pending slot is still free.
    for (let i = 0; i < TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS; i += 1) {
      await createTeleprompterUploadIntent({
        ownerId: OWNER,
        contentType: 'video/webm',
        now: NOW,
      });
    }
  });

  it('leaves expired uploads alone while the private store is not set up', async () => {
    await issuedIntent();
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);
    isTakeStorageConfigured.mockReturnValue(false);
    expect(
      await cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).toEqual({ scanned: 0, deleted: 0, failed: 0 });
    expect(delMock).not.toHaveBeenCalled();

    isTakeStorageConfigured.mockReturnValue(true);
    expect(
      await cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).toEqual({ scanned: 1, deleted: 1, failed: 0 });
  });

  it('hashes upload identities after normalizing case and whitespace', () => {
    expect(teleprompterUploadIdentityKey('  User_1 ')).toBe(
      teleprompterUploadIdentityKey('user_1')
    );
    expect(teleprompterUploadIdentityKey('user_1')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('names the upload path from the server and expires the intent', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });

    expect(intent.pathname).toBe(
      `jovie/teleprompter/takes/${OWNER}/${intent.takeId}.webm`
    );
    expect(intent.expiresAt).toBe(
      later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS).toISOString()
    );
  });

  it('carries one take from issue through save, consume and release', async () => {
    const intent = await issuedIntent();
    await bindTeleprompterUploadTokenExpiry({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      tokenValidUntil: later(60_000).getTime(),
      now: NOW,
    });

    const loaded = await loadTeleprompterUploadIntentForSave({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      takeId: intent.takeId,
      contentType: 'video/webm',
    });
    expect(loaded).toMatchObject({
      status: 'issued',
      pathname: intent.pathname,
    });

    await markTeleprompterUploadStored({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      takeId: intent.takeId,
      byteSize: 1024,
      now: NOW,
    });
    await consumeTeleprompterUploadIntent({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      now: NOW,
    });
    await expect(
      releaseTeleprompterUploadIntent({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        now: NOW,
      })
    ).resolves.toBeUndefined();
  });

  it('issues a direct-upload token for an intent exactly once', async () => {
    const intent = await issuedIntent();

    const error = await rejectsWithCode(
      issueTeleprompterUploadIntent({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        pathname: intent.pathname,
        now: NOW,
      }),
      'invalid-or-consumed-upload-intent'
    );
    expect(error.status).toBe(409);
  });

  it('refuses a token for another owner or another path', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });

    await rejectsWithCode(
      issueTeleprompterUploadIntent({
        ownerId: OTHER_OWNER,
        uploadIntentId: intent.uploadIntentId,
        pathname: intent.pathname,
        now: NOW,
      }),
      'invalid-or-consumed-upload-intent'
    );
    await rejectsWithCode(
      issueTeleprompterUploadIntent({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        pathname: `${intent.pathname}.extra`,
        now: NOW,
      }),
      'invalid-or-consumed-upload-intent'
    );
    await rejectsWithCode(
      issueTeleprompterUploadIntent({
        ownerId: OWNER,
        uploadIntentId: crypto.randomUUID(),
        pathname: intent.pathname,
        now: NOW,
      }),
      'invalid-or-consumed-upload-intent'
    );
  });

  it('caps concurrent pending uploads per owner', async () => {
    for (let i = 0; i < TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS; i += 1) {
      await createTeleprompterUploadIntent({
        ownerId: OWNER,
        contentType: 'video/webm',
        now: NOW,
      });
    }

    const error = await rejectsWithCode(
      createTeleprompterUploadIntent({
        ownerId: OWNER,
        contentType: 'video/webm',
        now: NOW,
      }),
      'take-pending-upload-limit-exceeded'
    );
    expect(error.status).toBe(429);
    await expect(
      createTeleprompterUploadIntent({
        ownerId: OTHER_OWNER,
        contentType: 'video/webm',
        now: NOW,
      })
    ).resolves.toMatchObject({ pathname: expect.any(String) });
  });

  it('rejects a provider token expiry that is not a finite time', async () => {
    const intent = await issuedIntent();

    const error = await rejectsWithCode(
      bindTeleprompterUploadTokenExpiry({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        tokenValidUntil: Number.NaN,
      }),
      'invalid-upload-token-expiry'
    );
    expect(error.status).toBe(500);
  });

  it('fails when the token expiry cannot be bound to an issued intent', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });

    await rejectsWithCode(
      bindTeleprompterUploadTokenExpiry({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        tokenValidUntil: later(60_000).getTime(),
        now: NOW,
      }),
      'upload-token-expiry-bind-failed'
    );
  });

  it('refuses to save a take that does not match its intent', async () => {
    const intent = await issuedIntent();

    const error = await rejectsWithCode(
      loadTeleprompterUploadIntentForSave({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        takeId: crypto.randomUUID(),
        contentType: 'video/webm',
      }),
      'invalid-upload-intent'
    );
    expect(error.status).toBe(422);
    await rejectsWithCode(
      loadTeleprompterUploadIntentForSave({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        takeId: intent.takeId,
        contentType: 'video/mp4',
      }),
      'invalid-upload-intent'
    );
  });

  it('refuses to save a take whose intent was never issued', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });

    await rejectsWithCode(
      loadTeleprompterUploadIntentForSave({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        takeId: intent.takeId,
        contentType: 'video/webm',
      }),
      'invalid-upload-intent'
    );
  });

  it('refuses to record, consume or release an unknown upload', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });

    await rejectsWithCode(
      markTeleprompterUploadStored({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        takeId: intent.takeId,
        byteSize: 1024,
        now: NOW,
      }),
      'invalid-or-expired-upload-intent'
    );
    await rejectsWithCode(
      consumeTeleprompterUploadIntent({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        now: NOW,
      }),
      'upload-intent-consume-failed'
    );
    await rejectsWithCode(
      releaseTeleprompterUploadIntent({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        now: NOW,
      }),
      'upload-intent-release-failed'
    );
  });

  it('keeps an issued upload reserved until the bound token expiry passes', async () => {
    const intent = await issuedIntent();
    const tokenValidUntil = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS * 2);
    await bindTeleprompterUploadTokenExpiry({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      tokenValidUntil: tokenValidUntil.getTime(),
      now: NOW,
    });

    await expect(
      cleanupExpiredTeleprompterUploadIntents({
        now: later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1),
      })
    ).resolves.toEqual({ scanned: 0, deleted: 0, failed: 0 });

    const afterToken = new Date(
      tokenValidUntil.getTime() + TELEPROMPTER_TAKE_TOKEN_EXPIRY_GRACE_MS + 1
    );
    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: afterToken })
    ).resolves.toEqual({ scanned: 1, deleted: 1, failed: 0 });
  });

  it('deletes both blobs of an expired upload and frees its slot', async () => {
    const intents = [];
    for (let i = 0; i < TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS; i += 1) {
      intents.push(
        await createTeleprompterUploadIntent({
          ownerId: OWNER,
          contentType: 'video/webm',
          now: NOW,
        })
      );
    }
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);

    await expect(
      cleanupExpiredTeleprompterUploadIntents({ ownerId: OWNER, now: expired })
    ).resolves.toEqual({
      scanned: TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
      deleted: TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
      failed: 0,
    });
    expect(delMock).toHaveBeenCalledWith(
      [
        intents[0]?.pathname,
        teleprompterTakeMetadataPath(OWNER, intents[0]?.takeId ?? ''),
      ],
      { token: 'test-token' }
    );
    await expect(
      createTeleprompterUploadIntent({
        ownerId: OWNER,
        contentType: 'video/webm',
        now: expired,
      })
    ).resolves.toMatchObject({ pathname: expect.any(String) });
  });

  it('keeps quota counted when deleting an expired upload fails', async () => {
    await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });
    delMock.mockRejectedValueOnce(new Error('blob provider unavailable'));
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);

    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).resolves.toEqual({ scanned: 1, deleted: 0, failed: 1 });
    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).resolves.toEqual({ scanned: 0, deleted: 0, failed: 0 });
  });
});
