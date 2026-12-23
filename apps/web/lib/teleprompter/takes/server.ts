import 'server-only';

import type { HandleUploadPresignedOptions } from '@vercel/blob/client';
import { z } from 'zod';
import { captureWarning } from '@/lib/error-tracking';
import {
  isOwnedTakeVideoPath,
  type SaveTeleprompterTakeInput,
  TELEPROMPTER_TAKE_LIST_MAX_PAGES,
  TELEPROMPTER_TAKE_MAX_BYTES,
  TELEPROMPTER_TAKE_PLAYBACK_LINK_TTL_MS,
  TELEPROMPTER_TAKE_SCHEMA_VERSION,
  type TeleprompterTakeRecord,
  TeleprompterTakeRecordSchema,
  teleprompterTakeBlobPrefix,
  teleprompterTakeMetadataPath,
} from './contract';
import { TeleprompterTakeError } from './errors';
import {
  abortTakeUpload,
  completeTakeUpload,
  deleteTakeObjects,
  isTakeStorageConfigured,
  listTakeObjects,
  listTakeUploadParts,
  putTakeRecord,
  readTakeRecord,
  readTakeStoredSize,
  signTakePlayback,
  TakeStorageError,
} from './storage';
import type { TeleprompterUploadIntent } from './upload-intent-schema';
import {
  consumeTeleprompterUploadIntent,
  loadTeleprompterUploadIntentForSave,
  markTeleprompterUploadStored,
  readTeleprompterUploadIntent,
  releaseTeleprompterUploadIntent,
} from './upload-intents';

export { TeleprompterTakeError } from './errors';

/**
 * Runs one storage step and names it when it fails, so a 500 says which
 * step broke (read, write) instead of a bare internal error.
 */
async function storageStep<T>(code: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TeleprompterTakeError) throw error;
    throw new TeleprompterTakeError(code, 500, { cause: error });
  }
}

async function readRecord(
  pathname: string
): Promise<TeleprompterTakeRecord | null> {
  const text = await readTakeRecord(pathname);
  if (text === null) return null;
  try {
    const parsed = TeleprompterTakeRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function writeRecord(
  ownerId: string,
  record: TeleprompterTakeRecord
): Promise<void> {
  await putTakeRecord(
    teleprompterTakeMetadataPath(ownerId, record.takeId),
    JSON.stringify(record)
  );
}

async function warnOversizedTake(): Promise<void> {
  await captureWarning('Removed an oversized teleprompter take', undefined, {
    maximumBytes: TELEPROMPTER_TAKE_MAX_BYTES,
  });
}

/**
 * Reads a stored video's real size and deletes the video when it is over the
 * per-take limit. A removed video keeps its intent's quota reservation until
 * the intent expires. Returns null when the video does not exist.
 */
async function enforceStoredVideoSize(
  pathname: string
): Promise<{ size: number; removed: boolean } | null> {
  const stored = await storageStep('take-video-read-failed', () =>
    readTakeStoredSize(pathname)
  );
  if (!stored) return null;
  const { size } = stored;
  if (size === null) {
    throw new TeleprompterTakeError('take-video-size-unconfirmed', 503);
  }
  if (size <= TELEPROMPTER_TAKE_MAX_BYTES) return { size, removed: false };
  await storageStep('take-oversized-delete-failed', () =>
    deleteTakeObjects([pathname])
  );
  await warnOversizedTake();
  return { size, removed: true };
}

const CompletionPayloadSchema = z
  .object({ uploadIntentId: z.string().uuid() })
  .strict();

/**
 * Checks a finished upload against the per-take limit. Call only with a
 * completion whose provider signature was verified. The path comes from the
 * stored intent and the size from storage, never from the request. A storage
 * failure throws so the provider retries.
 */
export async function enforceTeleprompterUploadSizeLimit({
  blob,
  tokenPayload,
}: Parameters<
  NonNullable<HandleUploadPresignedOptions['onUploadCompleted']>
>[0]): Promise<void> {
  let payload: unknown;
  try {
    payload = JSON.parse(tokenPayload ?? '');
  } catch {
    return;
  }
  const parsed = CompletionPayloadSchema.safeParse(payload);
  if (!parsed.success) return;
  const intent = await readTeleprompterUploadIntent(parsed.data.uploadIntentId);
  if (
    !intent ||
    intent.pathname !== blob.pathname ||
    !isOwnedTakeVideoPath(intent.ownerId, intent.pathname)
  ) {
    return;
  }
  await enforceStoredVideoSize(intent.pathname);
}

/**
 * Turns the uploaded parts into the video. The size comes from storage's own
 * list of parts, and is checked before the video exists, so an upload over the
 * limit never becomes a stored file. When the upload was already finished by
 * an earlier save, the stored video is checked instead.
 */
async function finishVideoUpload(
  intent: TeleprompterUploadIntent,
  declaredSize: number
): Promise<void> {
  const { pathname, uploadId } = intent;
  if (uploadId) {
    const parts = await storageStep('take-upload-read-failed', () =>
      listTakeUploadParts(pathname, uploadId)
    );
    if (parts) {
      const size = parts.reduce((total, part) => total + part.size, 0);
      if (size > TELEPROMPTER_TAKE_MAX_BYTES) {
        await storageStep('take-oversized-delete-failed', () =>
          abortTakeUpload(pathname, uploadId)
        );
        await warnOversizedTake();
        throw new TeleprompterTakeError('take-video-too-large', 413);
      }
      if (parts.length === 0) {
        throw new TeleprompterTakeError('take-video-missing', 422);
      }
      if (size !== declaredSize) {
        throw new TeleprompterTakeError('take-video-size-mismatch', 422);
      }
      const finished = await storageStep('take-upload-finish-failed', () =>
        completeTakeUpload(pathname, uploadId, parts).catch(error => {
          // A part was replaced after it was counted.
          if (
            error instanceof TakeStorageError &&
            error.code === 'InvalidPart'
          ) {
            throw new TeleprompterTakeError('take-video-changed', 409);
          }
          throw error;
        })
      );
      if (finished) return;
    }
  }
  const stored = await enforceStoredVideoSize(pathname);
  if (!stored) throw new TeleprompterTakeError('take-video-missing', 422);
  if (stored.removed) {
    throw new TeleprompterTakeError('take-video-too-large', 413);
  }
  if (stored.size !== declaredSize) {
    throw new TeleprompterTakeError('take-video-size-mismatch', 422);
  }
}

/**
 * Finishes the video upload and records the take. The stored video must have
 * the declared size; the server writes the sidecar, so a client never authors
 * stored metadata paths. A finished video whose sidecar was not written is
 * kept, so the same save can be sent again.
 */
export async function saveTeleprompterTake(
  ownerId: string,
  input: SaveTeleprompterTakeInput,
  now: Date = new Date()
): Promise<TeleprompterTakeRecord> {
  const uploadIntent = await loadTeleprompterUploadIntentForSave({
    ownerId,
    uploadIntentId: input.uploadIntentId,
    takeId: input.takeId,
    contentType: input.contentType,
  });
  const videoPathname = uploadIntent.pathname;
  await finishVideoUpload(uploadIntent, input.byteSize);
  await markTeleprompterUploadStored({
    ownerId,
    uploadIntentId: input.uploadIntentId,
    takeId: input.takeId,
    byteSize: input.byteSize,
    now,
  });
  const existing = await storageStep('take-record-read-failed', () =>
    readRecord(teleprompterTakeMetadataPath(ownerId, input.takeId))
  );
  const timestamp = now.toISOString();
  const record: TeleprompterTakeRecord = {
    schemaVersion: TELEPROMPTER_TAKE_SCHEMA_VERSION,
    takeId: input.takeId,
    videoPathname,
    uploadIntentId: input.uploadIntentId,
    contentType: input.contentType,
    byteSize: input.byteSize,
    durationMs: input.durationMs,
    takeNumber: input.takeNumber,
    title: input.title,
    kind: input.kind,
    source: input.source,
    ...(input.script ? { script: input.script } : {}),
    ...(input.question ? { question: input.question } : {}),
    ...(input.profileId ? { profileId: input.profileId } : {}),
    kept: existing?.kept ?? false,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  await storageStep('take-record-write-failed', () =>
    writeRecord(ownerId, record)
  );
  await consumeTeleprompterUploadIntent({
    ownerId,
    uploadIntentId: input.uploadIntentId,
    now,
  });
  return record;
}

export async function loadOwnedTeleprompterTake(
  ownerId: string,
  takeId: string
): Promise<TeleprompterTakeRecord> {
  let pathname: string;
  try {
    pathname = teleprompterTakeMetadataPath(ownerId, takeId);
  } catch {
    throw new TeleprompterTakeError('take-not-found', 404);
  }
  const record = await readRecord(pathname);
  if (!record || record.takeId !== takeId) {
    throw new TeleprompterTakeError('take-not-found', 404);
  }
  if (!record.videoPathname.startsWith(teleprompterTakeBlobPrefix(ownerId))) {
    throw new TeleprompterTakeError('take-not-found', 404);
  }
  return record;
}

export async function setTeleprompterTakeKept(
  ownerId: string,
  takeId: string,
  kept: boolean,
  now: Date = new Date()
): Promise<TeleprompterTakeRecord> {
  const record = await loadOwnedTeleprompterTake(ownerId, takeId);
  const updated = { ...record, kept, updatedAt: now.toISOString() };
  await writeRecord(ownerId, updated);
  return updated;
}

export async function deleteTeleprompterTake(
  ownerId: string,
  takeId: string
): Promise<void> {
  const record = await loadOwnedTeleprompterTake(ownerId, takeId);
  if (record.uploadIntentId) {
    await releaseTeleprompterUploadIntent({
      ownerId,
      uploadIntentId: record.uploadIntentId,
    });
  }
  await deleteTakeObjects([
    record.videoPathname,
    teleprompterTakeMetadataPath(ownerId, takeId),
  ]);
}

/** Newest first. Capped so one listing never fans out unbounded reads. */
export async function listTeleprompterTakes(
  ownerId: string,
  limit = 50
): Promise<TeleprompterTakeRecord[]> {
  // No bucket means nothing was ever saved, so the list is empty.
  if (!isTakeStorageConfigured()) return [];
  const prefix = teleprompterTakeBlobPrefix(ownerId);
  const metadata: { pathname: string; uploadedAt: Date; takeKey: string }[] =
    [];
  // Keeping a take rewrites its sidecar, so order by the video upload, which
  // never changes, to keep the newest takes inside the limit.
  const videoUploadedAt = new Map<string, number>();
  let cursor: string | undefined;
  let pageCount = 0;
  do {
    const page = await listTakeObjects({
      prefix,
      ...(cursor ? { cursor } : {}),
    });
    pageCount += 1;
    for (const { key, uploadedAt } of page.objects) {
      const takeKey = key.replace(/\.[^./]+$/, '');
      if (key.endsWith('.json')) {
        metadata.push({ pathname: key, uploadedAt, takeKey });
      } else {
        videoUploadedAt.set(takeKey, uploadedAt.getTime());
      }
    }
    cursor =
      pageCount < TELEPROMPTER_TAKE_LIST_MAX_PAGES ? page.cursor : undefined;
  } while (cursor);

  const createdAt = (entry: (typeof metadata)[number]) =>
    videoUploadedAt.get(entry.takeKey) ?? entry.uploadedAt.getTime();
  metadata.sort((a, b) => createdAt(b) - createdAt(a));
  const records = await Promise.all(
    metadata.slice(0, limit).map(entry => readRecord(entry.pathname))
  );
  return records
    .filter((record): record is TeleprompterTakeRecord => record !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A short-lived link to the owner's own video, for the media route only. */
export async function createTeleprompterTakePlaybackUrl(
  ownerId: string,
  takeId: string
): Promise<string> {
  const record = await loadOwnedTeleprompterTake(ownerId, takeId);
  return signTakePlayback(
    record.videoPathname,
    TELEPROMPTER_TAKE_PLAYBACK_LINK_TTL_MS / 1000
  );
}
