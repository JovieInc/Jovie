import 'server-only';

import { BlobNotFoundError, del, head, list, put } from '@vercel/blob';
import { getBlobWithRetry } from '@/lib/blob/get-with-retry';
import { getBlobCommandOptions } from '@/lib/blob-config';
import {
  type SaveTeleprompterTakeInput,
  TELEPROMPTER_TAKE_LIST_MAX_PAGES,
  TELEPROMPTER_TAKE_SCHEMA_VERSION,
  type TeleprompterTakeRecord,
  TeleprompterTakeRecordSchema,
  teleprompterTakeBlobPrefix,
  teleprompterTakeMetadataPath,
} from './contract';
import { TeleprompterTakeError } from './errors';
import {
  consumeTeleprompterUploadIntent,
  loadTeleprompterUploadIntentForSave,
  markTeleprompterUploadStored,
  releaseTeleprompterUploadIntent,
} from './upload-intents';
import {
  deleteOversizedTeleprompterTake,
  isOversizedTeleprompterTake,
} from './upload-size-limit';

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

/**
 * Reads a sidecar that may not exist yet. A private store can refuse a
 * download of a missing pathname instead of answering 404, so existence is
 * settled with head() first, which reports a missing blob as not found.
 */
async function readRecordIfExists(
  pathname: string
): Promise<TeleprompterTakeRecord | null> {
  try {
    await head(pathname, getBlobCommandOptions());
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
  return readRecord(pathname);
}

async function readRecord(
  pathname: string
): Promise<TeleprompterTakeRecord | null> {
  const blob = await getBlobWithRetry(
    pathname,
    {
      access: 'private',
      useCache: false,
      ...getBlobCommandOptions(),
    },
    'teleprompter.readRecord'
  );
  if (!blob || blob.statusCode !== 200 || !blob.stream) return null;
  const text = await new Response(blob.stream).text();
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
  await put(
    teleprompterTakeMetadataPath(ownerId, record.takeId),
    JSON.stringify(record),
    {
      access: 'private',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
      ...getBlobCommandOptions(),
    }
  );
}

/**
 * Records a take after its video upload finished. The video must already
 * exist at the owner's path with the declared type and size; the server
 * writes the sidecar, so a client never authors stored metadata paths.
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
  const uploaded = await head(videoPathname, getBlobCommandOptions()).catch(
    () => null
  );
  if (!uploaded || uploaded.pathname !== videoPathname) {
    throw new TeleprompterTakeError('take-video-missing', 422);
  }
  if (!Number.isSafeInteger(uploaded.size)) {
    throw new TeleprompterTakeError('take-video-size-unconfirmed', 503);
  }
  if (isOversizedTeleprompterTake(uploaded.size)) {
    await storageStep('take-oversized-delete-failed', () =>
      deleteOversizedTeleprompterTake(videoPathname)
    );
    throw new TeleprompterTakeError('take-video-too-large', 413);
  }
  if (uploaded.size !== input.byteSize) {
    throw new TeleprompterTakeError('take-video-size-mismatch', 422);
  }
  await markTeleprompterUploadStored({
    ownerId,
    uploadIntentId: input.uploadIntentId,
    takeId: input.takeId,
    byteSize: input.byteSize,
    now,
  });
  const existing = await storageStep('take-record-read-failed', () =>
    readRecordIfExists(teleprompterTakeMetadataPath(ownerId, input.takeId))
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
  await del(
    [record.videoPathname, teleprompterTakeMetadataPath(ownerId, takeId)],
    getBlobCommandOptions()
  );
}

/** Newest first. Capped so one listing never fans out unbounded reads. */
export async function listTeleprompterTakes(
  ownerId: string,
  limit = 50
): Promise<TeleprompterTakeRecord[]> {
  const prefix = teleprompterTakeBlobPrefix(ownerId);
  const metadata: { pathname: string; uploadedAt: Date; takeKey: string }[] =
    [];
  // Keeping a take rewrites its sidecar, so order by the video upload, which
  // never changes, to keep the newest takes inside the limit.
  const videoUploadedAt = new Map<string, number>();
  let cursor: string | undefined;
  let pageCount = 0;
  do {
    const page = await list({
      prefix,
      limit: 1000,
      ...(cursor ? { cursor } : {}),
      ...getBlobCommandOptions(),
    });
    pageCount += 1;
    for (const blob of page.blobs) {
      const takeKey = blob.pathname.replace(/\.[^./]+$/, '');
      if (blob.pathname.endsWith('.json')) {
        metadata.push({
          pathname: blob.pathname,
          uploadedAt: blob.uploadedAt,
          takeKey,
        });
      } else {
        videoUploadedAt.set(takeKey, blob.uploadedAt.getTime());
      }
    }
    cursor =
      page.hasMore && pageCount < TELEPROMPTER_TAKE_LIST_MAX_PAGES
        ? page.cursor
        : undefined;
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

export async function openTeleprompterTakeMedia(
  ownerId: string,
  takeId: string,
  range: string | null
) {
  const record = await loadOwnedTeleprompterTake(ownerId, takeId);
  const blob = await getBlobWithRetry(
    record.videoPathname,
    {
      access: 'private',
      useCache: false,
      ...(range ? { headers: { Range: range } } : {}),
      ...getBlobCommandOptions(),
    },
    'teleprompter.takeMedia'
  );
  if (!blob || blob.statusCode !== 200 || !blob.stream) {
    throw new TeleprompterTakeError('take-media-unavailable', 404);
  }
  return blob;
}
