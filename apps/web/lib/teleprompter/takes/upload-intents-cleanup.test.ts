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
  TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
  TELEPROMPTER_TAKE_PART_BYTES,
  TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS,
  TELEPROMPTER_TAKE_UPLOAD_LINK_TTL_MS,
  teleprompterTakeMetadataPath,
} from './contract';
import {
  cleanupExpiredTeleprompterUploadIntents,
  createTeleprompterUploadIntent,
  issueTeleprompterUploadIntent,
  readTeleprompterUploadIntent,
  resetTeleprompterUploadIntentsForTests,
  startTeleprompterTakeUpload,
} from './upload-intents';

const OWNER = 'user_owner';
const UPLOAD_ID = 'upload-1';
const NOW = new Date('2026-12-01T12:00:00.000Z');

function later(ms: number): Date {
  return new Date(NOW.getTime() + ms);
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

describe('teleprompter upload cleanup', () => {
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
