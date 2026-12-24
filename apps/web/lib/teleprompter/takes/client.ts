'use client';

import {
  type SaveTeleprompterTakeInput,
  TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES,
  TELEPROMPTER_TAKE_UPLOAD_TOKEN_PATH,
  TELEPROMPTER_TAKES_PATH,
  type TeleprompterTakeContentType,
  type TeleprompterTakeSummary,
  type TeleprompterTakeUploadParts,
} from './contract';

export function resolveTakeContentType(
  mimeType: string
): TeleprompterTakeContentType {
  const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES as readonly string[]
  ).includes(base)
    ? (base as TeleprompterTakeContentType)
    : 'video/webm';
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let code = `take-request-failed-${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) code = body.error;
    } catch {
      // Non-JSON error body.
    }
    throw new Error(code);
  }
  return (await response.json()) as T;
}

const PART_CONCURRENCY = 3;
const PART_ATTEMPTS = 4;
const PART_RETRY_BASE_MS = 1_000;

/** Sends one part, trying again when the connection or storage falters. */
async function uploadPart(
  url: string,
  part: Blob,
  signal: AbortSignal
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, {
      method: 'PUT',
      body: part,
      signal,
    }).catch(() => null);
    if (response?.ok) return;
    signal.throwIfAborted();
    const status = response?.status;
    const canRetry =
      status === undefined || status >= 500 || status === 408 || status === 429;
    if (!canRetry || attempt === PART_ATTEMPTS) {
      throw new Error(`take-upload-failed-${status ?? 'network'}`);
    }
    await new Promise(resolve =>
      setTimeout(resolve, PART_RETRY_BASE_MS * 2 ** (attempt - 1))
    );
  }
}

/** Sends every part, a few at a time. The first failure stops the rest. */
async function uploadParts(
  blob: Blob,
  { partBytes, partUrls }: TeleprompterTakeUploadParts
): Promise<void> {
  const stop = new AbortController();
  const queue = [...partUrls.entries()];
  const sendNext = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [index, url] = next;
      const start = index * partBytes;
      await uploadPart(url, blob.slice(start, start + partBytes), stop.signal);
    }
  };
  try {
    await Promise.all(Array.from({ length: PART_CONCURRENCY }, sendNext));
  } catch (error) {
    stop.abort();
    throw error;
  }
}

type UploadedTake = Pick<
  SaveTeleprompterTakeInput,
  'uploadIntentId' | 'takeId' | 'contentType' | 'byteSize'
>;

/** Videos already uploaded but not saved yet, so Retry save skips the upload. */
const unsavedUploads = new WeakMap<Blob, UploadedTake>();

async function uploadTakeVideo(blob: Blob): Promise<UploadedTake> {
  const contentType = resolveTakeContentType(blob.type);
  // The server creates and reserves the one-time storage intent and take id.
  const query = new URLSearchParams({ contentType });
  const { uploadIntentId, takeId, pathname } = await readJson<{
    uploadIntentId: string;
    takeId: string;
    pathname: string;
  }>(await fetch(`${TELEPROMPTER_TAKE_UPLOAD_TOKEN_PATH}?${query}`));
  const upload = await readJson<TeleprompterTakeUploadParts>(
    await fetch(
      `${TELEPROMPTER_TAKE_UPLOAD_TOKEN_PATH}?uploadIntentId=${encodeURIComponent(uploadIntentId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pathname, byteSize: blob.size }),
      }
    )
  );
  await uploadParts(blob, upload);
  return { uploadIntentId, takeId, contentType, byteSize: blob.size };
}

export async function uploadTeleprompterTake(params: {
  readonly blob: Blob;
  readonly metadata: Omit<SaveTeleprompterTakeInput, keyof UploadedTake>;
}): Promise<TeleprompterTakeSummary> {
  const { blob, metadata } = params;
  const uploaded = unsavedUploads.get(blob) ?? (await uploadTakeVideo(blob));
  unsavedUploads.set(blob, uploaded);
  const body: SaveTeleprompterTakeInput = { ...metadata, ...uploaded };
  const response = await fetch(TELEPROMPTER_TAKES_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  // Saved, or refused for good: the next try needs a new upload. Anything else
  // (signed out, rate limited, a server fault) can save this one later.
  if (response.ok || [409, 413, 422].includes(response.status)) {
    unsavedUploads.delete(blob);
  }
  const { take } = await readJson<{ take: TeleprompterTakeSummary }>(response);
  return take;
}

export async function setTeleprompterTakeKeptClient(
  takeId: string,
  kept: boolean
): Promise<TeleprompterTakeSummary> {
  const response = await fetch(`${TELEPROMPTER_TAKES_PATH}/${takeId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kept }),
  });
  const { take } = await readJson<{ take: TeleprompterTakeSummary }>(response);
  return take;
}

export async function deleteTeleprompterTakeClient(
  takeId: string
): Promise<void> {
  const response = await fetch(`${TELEPROMPTER_TAKES_PATH}/${takeId}`, {
    method: 'DELETE',
  });
  await readJson<{ ok: true }>(response);
}
