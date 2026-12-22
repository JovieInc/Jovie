import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { del } from '@vercel/blob';
import { env } from '@/lib/env-server';
import { getRedis } from '@/lib/redis';
import { redisStoreEnvFrom, selectRedisStore } from '@/lib/redis-store';
import {
  TELEPROMPTER_TAKE_CLEANUP_BATCH_SIZE,
  TELEPROMPTER_TAKE_MAX_BYTES,
  TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
  TELEPROMPTER_TAKE_MAX_STORED_OBJECTS,
  TELEPROMPTER_TAKE_STORAGE_QUOTA_BYTES,
  TELEPROMPTER_TAKE_TOKEN_EXPIRY_GRACE_MS,
  TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS,
  type TeleprompterTakeContentType,
  teleprompterTakeMetadataPath,
  teleprompterTakeVideoPath,
} from './contract';
import { TeleprompterTakeError } from './errors';
import {
  getTakeBlobOptions,
  isTakeStorageConfigured,
  requirePrivateTakeStorage,
} from './private-storage';
import {
  MemoryTeleprompterUploadIntentStore,
  RedisTeleprompterUploadIntentStore,
  type TeleprompterUploadIntent,
  type TeleprompterUploadIntentStore,
} from './upload-intent-store';

const memoryStore = new MemoryTeleprompterUploadIntentStore();
const CLEANUP_CLAIM_STALE_MS = 15 * 60 * 1000;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function teleprompterUploadIdentityKey(value: string): string {
  return sha256(value.trim().toLowerCase());
}

function getIntentStore(): TeleprompterUploadIntentStore {
  const decision = selectRedisStore(redisStoreEnvFrom(env));
  if (decision.kind === 'memory') {
    // Local development intentionally uses memory. An externally reachable
    // Vercel deployment must never mint tokens without durable accounting.
    if (env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production') {
      throw new TeleprompterTakeError('take-upload-admission-unavailable', 503);
    }
    return memoryStore;
  }
  const redis = getRedis();
  if (!redis) {
    throw new TeleprompterTakeError('take-upload-admission-unavailable', 503);
  }
  return new RedisTeleprompterUploadIntentStore(redis);
}

async function withIntentStore<T>(
  operation: (store: TeleprompterUploadIntentStore) => Promise<T>
): Promise<T> {
  try {
    return await operation(getIntentStore());
  } catch (error) {
    if (error instanceof TeleprompterTakeError) throw error;
    throw new TeleprompterTakeError('take-upload-admission-unavailable', 503, {
      cause: error,
    });
  }
}

export interface CreatedTeleprompterUploadIntent {
  readonly uploadIntentId: string;
  readonly takeId: string;
  readonly pathname: string;
  readonly expiresAt: string;
}

/**
 * Atomically reserves aggregate bytes, object count, and one pending slot.
 * Refuses first when takes have no private store to land in.
 */
export async function createTeleprompterUploadIntent(input: {
  readonly ownerId: string;
  readonly contentType: TeleprompterTakeContentType;
  readonly now?: Date;
}): Promise<CreatedTeleprompterUploadIntent> {
  await requirePrivateTakeStorage();
  const now = input.now ?? new Date();
  const ownerKey = teleprompterUploadIdentityKey(input.ownerId);
  await cleanupExpiredTeleprompterUploadIntents({
    ownerId: input.ownerId,
    now,
    limit: TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
  });

  const id = randomUUID();
  const takeId = randomUUID();
  const pathname = teleprompterTakeVideoPath(
    input.ownerId,
    takeId,
    input.contentType
  );
  const expiresAt = now.getTime() + TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS;
  const intent: TeleprompterUploadIntent = {
    id,
    ownerId: input.ownerId,
    ownerKey,
    takeId,
    pathname,
    contentType: input.contentType,
    status: 'pending',
    accountedBytes: TELEPROMPTER_TAKE_MAX_BYTES,
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
    expiresAt,
  };
  const admission = await withIntentStore(store =>
    store.reserve(intent, {
      maximumBytes: TELEPROMPTER_TAKE_STORAGE_QUOTA_BYTES,
      maximumObjects: TELEPROMPTER_TAKE_MAX_STORED_OBJECTS,
      maximumPending: TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS,
    })
  );
  if (admission !== 'reserved') {
    const code =
      admission === 'storage-quota'
        ? 'take-storage-quota-exceeded'
        : admission === 'object-count'
          ? 'take-count-limit-exceeded'
          : 'take-pending-upload-limit-exceeded';
    throw new TeleprompterTakeError(code, 429);
  }
  return {
    uploadIntentId: id,
    takeId,
    pathname,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

/** Changes pending to issued exactly once and binds the token to one path. */
export async function issueTeleprompterUploadIntent(input: {
  readonly ownerId: string;
  readonly uploadIntentId: string;
  readonly pathname: string;
  readonly now?: Date;
}): Promise<TeleprompterTakeContentType> {
  const intent = await withIntentStore(async store => {
    const candidate = await store.read(input.uploadIntentId);
    if (!candidate) return null;
    const issued = await store.issue({
      id: input.uploadIntentId,
      ownerId: input.ownerId,
      pathname: input.pathname,
      now: (input.now ?? new Date()).getTime(),
    });
    return issued ? candidate : null;
  });
  if (!intent) {
    throw new TeleprompterTakeError('invalid-or-consumed-upload-intent', 409);
  }
  return intent.contentType;
}

/** Keeps quota reserved until the provider-signed token can no longer upload. */
export async function bindTeleprompterUploadTokenExpiry(input: {
  readonly ownerId: string;
  readonly uploadIntentId: string;
  readonly tokenValidUntil: number;
  readonly now?: Date;
}): Promise<void> {
  if (!Number.isFinite(input.tokenValidUntil)) {
    throw new TeleprompterTakeError('invalid-upload-token-expiry', 500);
  }
  const now = input.now ?? new Date();
  const bound = await withIntentStore(store =>
    store.bindTokenExpiry({
      id: input.uploadIntentId,
      ownerId: input.ownerId,
      expiresAt:
        Math.floor(input.tokenValidUntil) +
        TELEPROMPTER_TAKE_TOKEN_EXPIRY_GRACE_MS,
      now: now.getTime(),
    })
  );
  if (!bound) {
    throw new TeleprompterTakeError('upload-token-expiry-bind-failed', 500);
  }
}

export async function readTeleprompterUploadIntent(
  uploadIntentId: string
): Promise<TeleprompterUploadIntent | null> {
  return withIntentStore(store => store.read(uploadIntentId));
}

export async function loadTeleprompterUploadIntentForSave(input: {
  readonly ownerId: string;
  readonly uploadIntentId: string;
  readonly takeId: string;
  readonly contentType: TeleprompterTakeContentType;
}): Promise<TeleprompterUploadIntent> {
  const intent = await withIntentStore(store =>
    store.read(input.uploadIntentId)
  );
  const expectedPathname = teleprompterTakeVideoPath(
    input.ownerId,
    input.takeId,
    input.contentType
  );
  if (
    !intent ||
    intent.ownerId !== input.ownerId ||
    intent.takeId !== input.takeId ||
    intent.contentType !== input.contentType ||
    intent.pathname !== expectedPathname ||
    !['issued', 'uploaded', 'consumed'].includes(intent.status)
  ) {
    throw new TeleprompterTakeError('invalid-upload-intent', 422);
  }
  return intent;
}

export async function markTeleprompterUploadStored(input: {
  readonly ownerId: string;
  readonly uploadIntentId: string;
  readonly takeId: string;
  readonly byteSize: number;
  readonly now?: Date;
}): Promise<void> {
  const marked = await withIntentStore(store =>
    store.markUploaded({
      id: input.uploadIntentId,
      ownerId: input.ownerId,
      takeId: input.takeId,
      byteSize: input.byteSize,
      now: (input.now ?? new Date()).getTime(),
    })
  );
  if (!marked) {
    throw new TeleprompterTakeError('invalid-or-expired-upload-intent', 409);
  }
}

export async function consumeTeleprompterUploadIntent(input: {
  readonly ownerId: string;
  readonly uploadIntentId: string;
  readonly now?: Date;
}): Promise<void> {
  const consumed = await withIntentStore(store =>
    store.finalize({
      id: input.uploadIntentId,
      ownerId: input.ownerId,
      now: (input.now ?? new Date()).getTime(),
    })
  );
  if (!consumed) {
    throw new TeleprompterTakeError('upload-intent-consume-failed', 409);
  }
}

export async function releaseTeleprompterUploadIntent(input: {
  readonly ownerId: string;
  readonly uploadIntentId: string;
  readonly now?: Date;
}): Promise<void> {
  const released = await withIntentStore(store =>
    store.release({
      id: input.uploadIntentId,
      ownerId: input.ownerId,
      now: (input.now ?? new Date()).getTime(),
    })
  );
  if (!released) {
    throw new TeleprompterTakeError('upload-intent-release-failed', 500);
  }
}

/** Claims a bounded batch, removes both possible blobs, then releases quota. */
export async function cleanupExpiredTeleprompterUploadIntents(input?: {
  readonly ownerId?: string;
  readonly now?: Date;
  readonly limit?: number;
}) {
  // Without the private store there is nothing to delete, and claiming would
  // release quota for files that were never checked.
  if (!isTakeStorageConfigured()) return { scanned: 0, deleted: 0, failed: 0 };
  const now = input?.now ?? new Date();
  const limit = Math.min(
    Math.max(input?.limit ?? TELEPROMPTER_TAKE_CLEANUP_BATCH_SIZE, 1),
    TELEPROMPTER_TAKE_CLEANUP_BATCH_SIZE
  );
  const store = getIntentStore();
  let claimed: TeleprompterUploadIntent[];
  try {
    claimed = await store.claimExpired({
      now: now.getTime(),
      staleBefore: now.getTime() - CLEANUP_CLAIM_STALE_MS,
      limit,
      ...(input?.ownerId
        ? { ownerKey: teleprompterUploadIdentityKey(input.ownerId) }
        : {}),
    });
  } catch (error) {
    throw new TeleprompterTakeError('take-upload-cleanup-unavailable', 503, {
      cause: error,
    });
  }

  let deleted = 0;
  let failed = 0;
  for (const intent of claimed) {
    try {
      await del(
        [
          intent.pathname,
          teleprompterTakeMetadataPath(intent.ownerId, intent.takeId),
        ],
        await getTakeBlobOptions()
      );
      if (!(await store.finalizeExpired(intent))) {
        throw new Error('upload-intent-cleanup-finalize-failed');
      }
      deleted += 1;
    } catch {
      // Leave the durable cleaning claim counted against quota. A later
      // cleanup retries it after the stale-claim window instead of failing open.
      failed += 1;
    }
  }
  return { scanned: claimed.length, deleted, failed };
}

/** Test-only reset for the intentional local-memory backend. */
export function resetTeleprompterUploadIntentsForTests(): void {
  memoryStore.clear();
}
