import 'server-only';

import { BlobNotFoundError, del, head } from '@vercel/blob';
import type { HandleUploadPresignedOptions } from '@vercel/blob/client';
import { z } from 'zod';
import { BASE_URL } from '@/constants/domains';
import { getBlobCommandOptions } from '@/lib/blob-config';
import { env } from '@/lib/env-server';
import { captureWarning } from '@/lib/error-tracking';
import {
  isOwnedTakeVideoPath,
  TELEPROMPTER_TAKE_MAX_BYTES,
  TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH,
} from './contract';
import { TeleprompterTakeError } from './errors';
import { readTeleprompterUploadIntent } from './upload-intents';

type UploadCompleted = Parameters<
  NonNullable<HandleUploadPresignedOptions['onUploadCompleted']>
>[0];

const CompletionPayloadSchema = z
  .object({ uploadIntentId: z.string().uuid() })
  .strict();

/**
 * Signed completion target for a take upload. Storage calls it after every
 * finished upload, single or multipart, so the stored size is always checked.
 * Undefined only outside Vercel, where storage cannot reach the server.
 */
export function teleprompterUploadCompletion(
  uploadIntentId: string
): { callbackUrl: string; tokenPayload: string } | undefined {
  if (env.VERCEL_ENV !== 'production' && env.VERCEL_ENV !== 'preview') {
    return undefined;
  }
  const origin =
    env.VERCEL_ENV === 'production'
      ? BASE_URL
      : env.VERCEL_URL && `https://${env.VERCEL_URL}`;
  if (!origin) {
    throw new TeleprompterTakeError('take-upload-completion-unavailable', 503);
  }
  return {
    callbackUrl: new URL(
      TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH,
      origin
    ).toString(),
    tokenPayload: JSON.stringify({ uploadIntentId }),
  };
}

export function isOversizedTeleprompterTake(size: number): boolean {
  return size > TELEPROMPTER_TAKE_MAX_BYTES;
}

/**
 * Removes one oversized take video. The intent keeps its quota reservation
 * until it expires, because its upload URL stays valid until then.
 */
export async function deleteOversizedTeleprompterTake(
  pathname: string
): Promise<void> {
  await del(pathname, getBlobCommandOptions());
  await captureWarning('Removed an oversized teleprompter take', undefined, {
    maximumBytes: TELEPROMPTER_TAKE_MAX_BYTES,
  });
}

/**
 * Checks a finished upload against the per-take limit. Call only with a
 * completion whose provider signature was verified. The path comes from the
 * stored intent and the size from storage, never from the request. A storage
 * failure throws so the provider retries.
 */
export async function enforceTeleprompterUploadSizeLimit({
  blob,
  tokenPayload,
}: UploadCompleted): Promise<'within-limit' | 'removed' | 'ignored'> {
  let payload: unknown;
  try {
    payload = JSON.parse(tokenPayload ?? '');
  } catch {
    return 'ignored';
  }
  const parsed = CompletionPayloadSchema.safeParse(payload);
  if (!parsed.success) return 'ignored';

  const intent = await readTeleprompterUploadIntent(parsed.data.uploadIntentId);
  if (
    !intent ||
    intent.pathname !== blob.pathname ||
    !isOwnedTakeVideoPath(intent.ownerId, intent.pathname)
  ) {
    return 'ignored';
  }

  try {
    const stored = await head(intent.pathname, getBlobCommandOptions());
    if (!Number.isSafeInteger(stored.size)) {
      throw new TeleprompterTakeError('take-video-size-unconfirmed', 503);
    }
    if (!isOversizedTeleprompterTake(stored.size)) return 'within-limit';
  } catch (error) {
    if (error instanceof BlobNotFoundError) return 'ignored';
    throw error;
  }
  await deleteOversizedTeleprompterTake(intent.pathname);
  return 'removed';
}
