import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Part {
  partNumber: number;
  etag: string;
  size: number;
}

const {
  store,
  uploads,
  mockAbort,
  mockComplete,
  mockDelete,
  mockList,
  mockListParts,
  mockPutRecord,
  mockReadRecord,
  mockReadSize,
  mockSignPlayback,
  mockCaptureWarning,
  mockLoadUploadIntent,
  mockMarkUploadStored,
  mockConsumeUploadIntent,
  mockReleaseUploadIntent,
  mockTakeStorageConfigured,
} = vi.hoisted(() => {
  const store = new Map<
    string,
    { body: string; uploadedAt: Date; size: number | null }
  >();
  const uploads = new Map<string, Part[]>();
  // A fixed, ticking clock for uploads so list order never depends on
  // the real time.
  let uploadClock = Date.UTC(2026, 10, 7, 23, 0, 0);
  const add = (key: string, body: string, size: number) => {
    store.set(key, {
      body,
      uploadedAt: new Date((uploadClock += 1000)),
      size,
    });
  };
  return {
    store,
    uploads,
    mockPutRecord: vi.fn(async (key: string, json: string) => {
      add(key, json, json.length);
    }),
    mockReadRecord: vi.fn(async (key: string) => store.get(key)?.body ?? null),
    mockReadSize: vi.fn(async (key: string) => {
      const entry = store.get(key);
      return entry ? { size: entry.size } : null;
    }),
    mockList: vi.fn(
      async ({
        prefix,
      }: {
        prefix: string;
        cursor?: string;
      }): Promise<{
        objects: { key: string; size: number; uploadedAt: Date }[];
        cursor?: string;
      }> => ({
        objects: [...store.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, entry]) => ({
            key,
            size: entry.size ?? 0,
            uploadedAt: entry.uploadedAt,
          })),
      })
    ),
    mockDelete: vi.fn(async (keys: readonly string[]) => {
      for (const key of keys) store.delete(key);
    }),
    mockListParts: vi.fn(
      async (_key: string, uploadId: string) => uploads.get(uploadId) ?? null
    ),
    mockComplete: vi.fn(
      async (key: string, uploadId: string, parts: readonly Part[]) => {
        if (!uploads.delete(uploadId)) return false;
        add(
          key,
          'video',
          parts.reduce((total, part) => total + part.size, 0)
        );
        return true;
      }
    ),
    mockAbort: vi.fn(async (_key: string, uploadId: string) => {
      uploads.delete(uploadId);
    }),
    mockSignPlayback: vi.fn(
      async (key: string, seconds: number) =>
        `https://takes.test/${key}?expires=${seconds}`
    ),
    mockCaptureWarning: vi.fn(),
    mockLoadUploadIntent: vi.fn(),
    mockMarkUploadStored: vi.fn(),
    mockConsumeUploadIntent: vi.fn(),
    mockReleaseUploadIntent: vi.fn(),
    mockTakeStorageConfigured: vi.fn(() => true),
  };
});

vi.mock('@/lib/error-tracking', () => ({ captureWarning: mockCaptureWarning }));
vi.mock('./storage', async importOriginal => ({
  TakeStorageError: (await importOriginal<typeof import('./storage')>())
    .TakeStorageError,
  abortTakeUpload: mockAbort,
  completeTakeUpload: mockComplete,
  deleteTakeObjects: mockDelete,
  isTakeStorageConfigured: mockTakeStorageConfigured,
  listTakeObjects: mockList,
  listTakeUploadParts: mockListParts,
  putTakeRecord: mockPutRecord,
  readTakeRecord: mockReadRecord,
  readTakeStoredSize: mockReadSize,
  signTakePlayback: mockSignPlayback,
}));
vi.mock('./upload-intents', () => ({
  loadTeleprompterUploadIntentForSave: mockLoadUploadIntent,
  markTeleprompterUploadStored: mockMarkUploadStored,
  consumeTeleprompterUploadIntent: mockConsumeUploadIntent,
  releaseTeleprompterUploadIntent: mockReleaseUploadIntent,
}));

import { TELEPROMPTER_TAKE_MAX_BYTES } from './contract';
import {
  createTeleprompterTakePlaybackUrl,
  deleteTeleprompterTake,
  listTeleprompterTakes,
  loadOwnedTeleprompterTake,
  saveTeleprompterTake,
  setTeleprompterTakeKept,
  TeleprompterTakeError,
} from './server';
import { TakeStorageError } from './storage';

const OWNER = 'user_owner';
const TAKE_ID = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
const UPLOAD_INTENT_ID = 'f17afbe2-c519-4d92-8816-691b35f5e782';
const VIDEO = `jovie/teleprompter/takes/${OWNER}/${TAKE_ID}.webm`;
const VIDEO_UPLOADED_AT = new Date('2026-11-07T22:59:00Z');

const input = {
  uploadIntentId: UPLOAD_INTENT_ID,
  takeId: TAKE_ID,
  contentType: 'video/webm' as const,
  byteSize: 5,
  durationMs: 42_000,
  takeNumber: 1,
  title: 'Release day shout-out',
  kind: 'promo' as const,
  source: 'script' as const,
  script: 'Tonight I play it live.',
};

const UPLOAD_ID = 'upload-1';

/** An upload whose parts are stored but not joined into a video yet. */
function uploadParts(...sizes: number[]) {
  store.delete(VIDEO);
  uploads.set(
    UPLOAD_ID,
    sizes.map((size, index) => ({
      partNumber: index + 1,
      etag: `"part-${index + 1}"`,
      size,
    }))
  );
  mockLoadUploadIntent.mockResolvedValue({
    pathname: VIDEO,
    uploadId: UPLOAD_ID,
  });
}

describe('teleprompter take storage', () => {
  beforeEach(() => {
    store.clear();
    uploads.clear();
    vi.clearAllMocks();
    store.set(VIDEO, { body: 'video', uploadedAt: VIDEO_UPLOADED_AT, size: 5 });
    mockLoadUploadIntent.mockImplementation(
      async ({
        takeId,
        contentType,
      }: {
        takeId: string;
        contentType: string;
      }) => {
        const extension = contentType === 'video/mp4' ? 'mp4' : 'webm';
        return {
          pathname: `jovie/teleprompter/takes/${OWNER}/${takeId}.${extension}`,
        };
      }
    );
    mockMarkUploadStored.mockResolvedValue(undefined);
    mockConsumeUploadIntent.mockResolvedValue(undefined);
    mockReleaseUploadIntent.mockResolvedValue(undefined);
  });

  it('writes a private sidecar once the video is uploaded', async () => {
    const record = await saveTeleprompterTake(
      OWNER,
      input,
      new Date('2026-11-07T23:00:00Z')
    );
    expect(record).toMatchObject({
      takeId: TAKE_ID,
      videoPathname: VIDEO,
      uploadIntentId: UPLOAD_INTENT_ID,
      kept: false,
    });
    expect(mockMarkUploadStored).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER,
        uploadIntentId: UPLOAD_INTENT_ID,
        byteSize: 5,
      })
    );
    expect(mockConsumeUploadIntent).toHaveBeenCalledWith(
      expect.objectContaining({ uploadIntentId: UPLOAD_INTENT_ID })
    );
    expect(mockPutRecord).toHaveBeenCalledWith(
      `jovie/teleprompter/takes/${OWNER}/${TAKE_ID}.json`,
      expect.any(String)
    );
  });

  it('refuses metadata for a video that was never uploaded or does not match', async () => {
    store.delete(VIDEO);
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-missing',
      status: 422,
    });
    store.set(VIDEO, {
      body: 'video!',
      uploadedAt: VIDEO_UPLOADED_AT,
      size: 6,
    });
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-size-mismatch',
    });
  });

  it('keeps the kept flag and created time when the same take is saved again', async () => {
    await saveTeleprompterTake(OWNER, input, new Date('2026-11-07T23:00:00Z'));
    await setTeleprompterTakeKept(OWNER, TAKE_ID, true);
    const again = await saveTeleprompterTake(
      OWNER,
      input,
      new Date('2026-11-07T23:05:00Z')
    );
    expect(again.kept).toBe(true);
    expect(again.createdAt).toBe('2026-11-07T23:00:00.000Z');
  });

  it('never reads another owner take', async () => {
    await saveTeleprompterTake(OWNER, input);
    await expect(
      loadOwnedTeleprompterTake('user_other', TAKE_ID)
    ).rejects.toBeInstanceOf(TeleprompterTakeError);
    await expect(
      loadOwnedTeleprompterTake(OWNER, '../../etc')
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('lists only the owner sidecars, newest first', async () => {
    await saveTeleprompterTake(OWNER, input, new Date('2026-11-07T23:00:00Z'));
    const second = '2b4e28ba-2fa1-41d2-883f-0016d3cca427';
    store.set(`jovie/teleprompter/takes/${OWNER}/${second}.webm`, {
      body: 'video',
      uploadedAt: VIDEO_UPLOADED_AT,
      size: 5,
    });
    await saveTeleprompterTake(
      OWNER,
      { ...input, takeId: second, takeNumber: 2 },
      new Date('2026-11-07T23:10:00Z')
    );
    const takes = await listTeleprompterTakes(OWNER);
    expect(takes.map(take => take.takeNumber)).toEqual([2, 1]);
    expect(await listTeleprompterTakes('user_other')).toEqual([]);
  });

  it('keeps the newest takes inside the limit after an old one is kept', async () => {
    const newer = '3c5f39cb-3ab2-42e3-994f-1127e4ddb538';
    const prefix = `jovie/teleprompter/takes/${OWNER}/`;
    store.set(`${prefix}${TAKE_ID}.webm`, {
      body: 'video',
      uploadedAt: new Date('2026-11-07T23:00:00Z'),
      size: 5,
    });
    store.set(`${prefix}${newer}.webm`, {
      body: 'video',
      uploadedAt: new Date('2026-11-07T23:10:00Z'),
      size: 5,
    });
    await saveTeleprompterTake(OWNER, input, new Date('2026-11-07T23:00:00Z'));
    await saveTeleprompterTake(
      OWNER,
      { ...input, takeId: newer, takeNumber: 2 },
      new Date('2026-11-07T23:10:00Z')
    );
    await setTeleprompterTakeKept(OWNER, TAKE_ID, true);
    // The rewrite left the old take's sidecar newer than the new take's.
    const sidecarAt = {
      [TAKE_ID]: '2026-11-09T09:00:00Z',
      [newer]: '2026-11-07T23:10:00Z',
    };
    for (const [takeId, at] of Object.entries(sidecarAt)) {
      const sidecar = store.get(`${prefix}${takeId}.json`);
      if (sidecar) sidecar.uploadedAt = new Date(at);
    }

    const takes = await listTeleprompterTakes(OWNER, 1);
    expect(takes.map(take => take.takeNumber)).toEqual([2]);
  });

  it('deletes the video and the sidecar together', async () => {
    await saveTeleprompterTake(OWNER, input);
    await deleteTeleprompterTake(OWNER, TAKE_ID);
    expect(mockDelete).toHaveBeenCalledWith([
      VIDEO,
      `jovie/teleprompter/takes/${OWNER}/${TAKE_ID}.json`,
    ]);
    expect(mockReleaseUploadIntent).toHaveBeenCalledWith({
      ownerId: OWNER,
      uploadIntentId: UPLOAD_INTENT_ID,
    });
    const releaseOrder =
      mockReleaseUploadIntent.mock.invocationCallOrder[0] ??
      Number.POSITIVE_INFINITY;
    const deleteOrder =
      mockDelete.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY;
    expect(releaseOrder).toBeLessThan(deleteOrder);
    expect(store.size).toBe(0);
  });

  it('bounds provider listing even when every page reports more data', async () => {
    for (let page = 1; page <= 5; page += 1) {
      mockList.mockImplementationOnce(async () => ({
        objects: [],
        cursor: `cursor-${page}`,
      }));
    }

    await expect(listTeleprompterTakes(OWNER)).resolves.toEqual([]);
    expect(mockList).toHaveBeenCalledTimes(5);
  });

  it('stops, and writes nothing, when storage refuses to read the sidecar', async () => {
    mockReadRecord.mockRejectedValueOnce(
      new TakeStorageError('read-record', 403, 'AccessDenied')
    );
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-record-read-failed',
      status: 500,
    });
    expect(mockPutRecord).not.toHaveBeenCalled();
  });

  it('names the storage step when the sidecar write fails', async () => {
    mockPutRecord.mockRejectedValueOnce(new Error('store unavailable'));
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-record-write-failed',
      status: 500,
    });
  });

  it('lists nothing, without asking storage, while takes have no bucket', async () => {
    mockTakeStorageConfigured.mockReturnValueOnce(false);
    expect(await listTeleprompterTakes(OWNER)).toEqual([]);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('signs a playback link for the owner only', async () => {
    await saveTeleprompterTake(OWNER, input);
    expect(await createTeleprompterTakePlaybackUrl(OWNER, TAKE_ID)).toContain(
      VIDEO
    );
    mockSignPlayback.mockClear();
    await expect(
      createTeleprompterTakePlaybackUrl('user_other', TAKE_ID)
    ).rejects.toMatchObject({ code: 'take-not-found', status: 404 });
    expect(mockSignPlayback).not.toHaveBeenCalled();
  });

  it('joins exactly the parts it counted, then records the take', async () => {
    uploadParts(3, 2);
    const listed = uploads.get(UPLOAD_ID);

    await expect(saveTeleprompterTake(OWNER, input)).resolves.toMatchObject({
      videoPathname: VIDEO,
      byteSize: 5,
    });
    expect(mockComplete).toHaveBeenCalledWith(VIDEO, UPLOAD_ID, listed);
    expect(store.get(VIDEO)?.size).toBe(5);
  });

  it('discards an upload over the limit before a video exists', async () => {
    uploadParts(TELEPROMPTER_TAKE_MAX_BYTES, 1);

    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-too-large',
      status: 413,
    });
    expect(mockAbort).toHaveBeenCalledWith(VIDEO, UPLOAD_ID);
    expect(mockComplete).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
    expect(mockCaptureWarning).toHaveBeenCalledTimes(1);
  });

  it('refuses an upload that is empty or not the declared size', async () => {
    uploadParts();
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-missing',
      status: 422,
    });
    uploadParts(4);
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-size-mismatch',
      status: 422,
    });
    expect(mockComplete).not.toHaveBeenCalled();
    expect(mockPutRecord).not.toHaveBeenCalled();
  });

  it('refuses a part that was replaced after it was counted', async () => {
    uploadParts(5);
    mockComplete.mockRejectedValueOnce(
      new TakeStorageError('complete-upload', 400, 'InvalidPart')
    );
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-changed',
      status: 409,
    });
    expect(mockPutRecord).not.toHaveBeenCalled();
  });

  it('names the step when storage cannot list or join the parts', async () => {
    uploadParts(5);
    mockListParts.mockRejectedValueOnce(
      new TakeStorageError('list-parts', 503, 'SlowDown')
    );
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-upload-read-failed',
      status: 500,
    });
    mockComplete.mockRejectedValueOnce(
      new TakeStorageError('complete-upload', 503, 'SlowDown')
    );
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-upload-finish-failed',
      status: 500,
    });
    expect(mockPutRecord).not.toHaveBeenCalled();
  });

  it('saves again after the video was joined but the sidecar write failed', async () => {
    uploadParts(5);
    mockPutRecord.mockRejectedValueOnce(new Error('store unavailable'));
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-record-write-failed',
    });
    expect(store.has(VIDEO)).toBe(true);

    await expect(saveTeleprompterTake(OWNER, input)).resolves.toMatchObject({
      takeId: TAKE_ID,
    });
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  it('still applies the limit and size to a video that is already joined', async () => {
    uploadParts(5);
    uploads.clear();
    const stored = (size: number | null) =>
      store.set(VIDEO, { body: 'video', uploadedAt: VIDEO_UPLOADED_AT, size });

    stored(6);
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-size-mismatch',
    });
    stored(null);
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-size-unconfirmed',
      status: 503,
    });
    stored(TELEPROMPTER_TAKE_MAX_BYTES + 1);
    await expect(saveTeleprompterTake(OWNER, input)).rejects.toMatchObject({
      code: 'take-video-too-large',
      status: 413,
    });
    expect(store.has(VIDEO)).toBe(false);
    expect(mockPutRecord).not.toHaveBeenCalled();
  });
});
