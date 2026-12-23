import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  abortTakeUpload: vi.fn(),
  createTakeUpload: vi.fn(),
  deleteTakeObjects: vi.fn(),
  isTakeStorageConfigured: vi.fn(),
  requireTakeStorage: vi.fn(),
  signTakePartUploads: vi.fn(),
}));
const captureWarning = vi.hoisted(() => vi.fn());

vi.mock('./storage', () => storage);
vi.mock('@/lib/error-tracking', () => ({ captureWarning }));

import {
  TELEPROMPTER_TAKE_MAX_BYTES,
  TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
  TELEPROMPTER_TAKE_PART_BYTES,
  TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS,
  TELEPROMPTER_TAKE_UPLOAD_LINK_TTL_MS,
  teleprompterTakeMetadataPath,
} from './contract';
import { TeleprompterTakeError } from './errors';
import { MemoryTeleprompterUploadIntentStore } from './upload-intent-store';
import {
  cleanupExpiredTeleprompterUploadIntents,
  consumeTeleprompterUploadIntent,
  createTeleprompterUploadIntent,
  issueTeleprompterUploadIntent,
  loadTeleprompterUploadIntentForSave,
  markTeleprompterUploadStored,
  readTeleprompterUploadIntent,
  releaseTeleprompterUploadIntent,
  resetTeleprompterUploadIntentsForTests,
  startTeleprompterTakeUpload,
  teleprompterUploadIdentityKey,
} from './upload-intents';

const OWNER = 'user_owner';
const OTHER_OWNER = 'user_other';
const UPLOAD_ID = 'upload-1';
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

/** An intent whose upload is open in storage, with its links handed out. */
async function startedUpload(startedAt: Date = NOW) {
  const intent = await createTeleprompterUploadIntent({
    ownerId: OWNER,
    contentType: 'video/webm',
    now: NOW,
  });
  const upload = await startTeleprompterTakeUpload({
    ownerId: OWNER,
    uploadIntentId: intent.uploadIntentId,
    pathname: intent.pathname,
    byteSize: TELEPROMPTER_TAKE_PART_BYTES + 1,
    now: startedAt,
  });
  return { intent, upload };
}

describe('teleprompter upload intents', () => {
  beforeEach(() => {
    resetTeleprompterUploadIntentsForTests();
    vi.resetAllMocks();
    storage.isTakeStorageConfigured.mockReturnValue(true);
    storage.abortTakeUpload.mockResolvedValue(undefined);
    storage.deleteTakeObjects.mockResolvedValue(undefined);
    storage.createTakeUpload.mockResolvedValue(UPLOAD_ID);
    storage.signTakePartUploads.mockImplementation(
      async ({ partCount }: { partCount: number }) =>
        Array.from({ length: partCount }, (_, i) => `https://part.test/${i}`)
    );
  });

  it('refuses a reservation before spending quota when takes have no bucket', async () => {
    storage.requireTakeStorage.mockImplementationOnce(() => {
      throw new TeleprompterTakeError('take-storage-not-configured', 503);
    });
    await rejectsWithCode(
      createTeleprompterUploadIntent({
        ownerId: OWNER,
        contentType: 'video/webm',
        now: NOW,
      }),
      'take-storage-not-configured'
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

  it('leaves expired uploads alone while takes have no bucket', async () => {
    await issuedIntent();
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);
    storage.isTakeStorageConfigured.mockReturnValue(false);
    expect(
      await cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).toEqual({ scanned: 0, deleted: 0, failed: 0 });
    expect(storage.deleteTakeObjects).not.toHaveBeenCalled();

    storage.isTakeStorageConfigured.mockReturnValue(true);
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
    const { intent } = await startedUpload();

    const loaded = await loadTeleprompterUploadIntentForSave({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      takeId: intent.takeId,
      contentType: 'video/webm',
    });
    expect(loaded).toMatchObject({
      status: 'issued',
      pathname: intent.pathname,
      uploadId: UPLOAD_ID,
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

  it('opens one upload and returns a link for each part', async () => {
    const { intent, upload } = await startedUpload();

    expect(storage.createTakeUpload).toHaveBeenCalledWith(
      intent.pathname,
      'video/webm'
    );
    expect(storage.signTakePartUploads).toHaveBeenCalledWith({
      key: intent.pathname,
      uploadId: UPLOAD_ID,
      partCount: 2,
      expiresInSeconds: TELEPROMPTER_TAKE_UPLOAD_LINK_TTL_MS / 1000,
    });
    expect(upload).toEqual({
      partBytes: TELEPROMPTER_TAKE_PART_BYTES,
      partUrls: ['https://part.test/0', 'https://part.test/1'],
    });
    await rejectsWithCode(
      startTeleprompterTakeUpload({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        pathname: intent.pathname,
        byteSize: 1,
        now: NOW,
      }),
      'invalid-or-consumed-upload-intent'
    );
    expect(storage.createTakeUpload).toHaveBeenCalledTimes(1);
  });

  it('covers the largest take with the parts it signs', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });
    const { partUrls } = await startTeleprompterTakeUpload({
      ownerId: OWNER,
      uploadIntentId: intent.uploadIntentId,
      pathname: intent.pathname,
      byteSize: TELEPROMPTER_TAKE_MAX_BYTES,
      now: NOW,
    });
    expect(partUrls.length * TELEPROMPTER_TAKE_PART_BYTES).toBeGreaterThan(
      TELEPROMPTER_TAKE_MAX_BYTES - 1
    );
    expect(partUrls.length).toBe(47);
  });

  it('keeps the intent usable when takes have no bucket yet', async () => {
    const intent = await createTeleprompterUploadIntent({
      ownerId: OWNER,
      contentType: 'video/webm',
      now: NOW,
    });
    const start = () =>
      startTeleprompterTakeUpload({
        ownerId: OWNER,
        uploadIntentId: intent.uploadIntentId,
        pathname: intent.pathname,
        byteSize: 1,
        now: NOW,
      });
    storage.requireTakeStorage.mockImplementationOnce(() => {
      throw new TeleprompterTakeError('take-storage-not-configured', 503);
    });
    await rejectsWithCode(start(), 'take-storage-not-configured');
    await expect(start()).resolves.toMatchObject({
      partUrls: [expect.any(String)],
    });
  });

  it('stops the upload and returns no links when its id cannot be saved', async () => {
    const bindUpload = vi
      .spyOn(MemoryTeleprompterUploadIntentStore.prototype, 'bindUpload')
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('redis unavailable'));

    const refused = await rejectsWithCode(
      startedUpload(),
      'take-upload-bind-failed'
    );
    expect(refused.status).toBe(500);
    expect(storage.abortTakeUpload).toHaveBeenCalledTimes(1);

    // A failed stop must not hide the reason no links were returned.
    storage.abortTakeUpload.mockRejectedValueOnce(new Error('timeout'));
    await rejectsWithCode(startedUpload(), 'take-upload-admission-unavailable');
    expect(storage.abortTakeUpload).toHaveBeenLastCalledWith(
      expect.stringContaining(OWNER),
      UPLOAD_ID
    );
    expect(captureWarning).toHaveBeenCalledTimes(1);
    expect(storage.signTakePartUploads).not.toHaveBeenCalled();
    bindUpload.mockRestore();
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

  it('keeps an upload reserved until its links have expired', async () => {
    // Started late, so the links outlive the time the intent began with.
    const lateBy = 60 * 60 * 1000;
    await startedUpload(later(lateBy));

    await expect(
      cleanupExpiredTeleprompterUploadIntents({
        now: later(lateBy + TELEPROMPTER_TAKE_UPLOAD_LINK_TTL_MS),
      })
    ).resolves.toEqual({ scanned: 0, deleted: 0, failed: 0 });
    await expect(
      cleanupExpiredTeleprompterUploadIntents({
        now: later(lateBy + TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1),
      })
    ).resolves.toEqual({ scanned: 1, deleted: 1, failed: 0 });
  });

  it('stops an unfinished upload before deleting its files', async () => {
    const { intent } = await startedUpload();
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);

    await cleanupExpiredTeleprompterUploadIntents({ now: expired });
    expect(storage.abortTakeUpload).toHaveBeenCalledWith(
      intent.pathname,
      UPLOAD_ID
    );
    expect(storage.abortTakeUpload.mock.invocationCallOrder[0]).toBeLessThan(
      storage.deleteTakeObjects.mock.invocationCallOrder[0] ?? 0
    );
  });

  it('keeps the intent for a retry when the upload cannot be stopped', async () => {
    const { intent } = await startedUpload();
    storage.abortTakeUpload.mockRejectedValueOnce(new Error('timeout'));
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);

    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).resolves.toEqual({ scanned: 1, deleted: 0, failed: 1 });
    expect(storage.deleteTakeObjects).not.toHaveBeenCalled();
    await expect(
      readTeleprompterUploadIntent(intent.uploadIntentId)
    ).resolves.toMatchObject({ status: 'cleaning', uploadId: UPLOAD_ID });

    const nextRun = new Date(expired.getTime() + 16 * 60 * 1000);
    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: nextRun })
    ).resolves.toEqual({ scanned: 1, deleted: 1, failed: 0 });
  });

  it('deletes both files of an expired upload and frees its slot', async () => {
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
    // Never started, so there is no upload to stop.
    expect(storage.abortTakeUpload).not.toHaveBeenCalled();
    expect(storage.deleteTakeObjects).toHaveBeenCalledWith([
      intents[0]?.pathname,
      teleprompterTakeMetadataPath(OWNER, intents[0]?.takeId ?? ''),
    ]);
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
    storage.deleteTakeObjects.mockRejectedValueOnce(
      new Error('storage unavailable')
    );
    const expired = later(TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS + 1);

    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).resolves.toEqual({ scanned: 1, deleted: 0, failed: 1 });
    await expect(
      cleanupExpiredTeleprompterUploadIntents({ now: expired })
    ).resolves.toEqual({ scanned: 0, deleted: 0, failed: 0 });
  });
});
