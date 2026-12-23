import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { MemoryTeleprompterUploadIntentStore } from './upload-intent-memory-store';
import type { TeleprompterUploadIntent } from './upload-intent-store';

const OWNER = 'user_owner';
const OWNER_KEY = 'a'.repeat(64);
const TAKE_ID = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
const INTENT_ID = 'f17afbe2-c519-4d92-8816-691b35f5e782';
const SECOND_TAKE_ID = '2b4e28ba-2fa1-41d2-883f-0016d3cca427';
const SECOND_INTENT_ID = '72c21626-a99e-4fc4-b887-00a8de768ae6';

function intent(overrides: Partial<TeleprompterUploadIntent> = {}) {
  return {
    id: INTENT_ID,
    ownerId: OWNER,
    ownerKey: OWNER_KEY,
    takeId: TAKE_ID,
    pathname: `jovie/teleprompter/takes/${OWNER}/${TAKE_ID}.webm`,
    contentType: 'video/webm' as const,
    status: 'pending' as const,
    accountedBytes: 750,
    createdAt: 1_000,
    updatedAt: 1_000,
    expiresAt: 10_000,
    ...overrides,
  } satisfies TeleprompterUploadIntent;
}

function secondIntent() {
  return intent({
    id: SECOND_INTENT_ID,
    takeId: SECOND_TAKE_ID,
    pathname: `jovie/teleprompter/takes/${OWNER}/${SECOND_TAKE_ID}.webm`,
  });
}

describe('teleprompter upload intent accounting', () => {
  let store: MemoryTeleprompterUploadIntentStore;

  beforeEach(() => {
    store = new MemoryTeleprompterUploadIntentStore();
  });

  it('atomically caps reserved bytes, objects, and pending intents', async () => {
    await expect(
      store.reserve(intent(), {
        maximumBytes: 749,
        maximumObjects: 10,
        maximumPending: 3,
      })
    ).resolves.toBe('storage-quota');

    await expect(
      store.reserve(intent(), {
        maximumBytes: 10_000,
        maximumObjects: 10,
        maximumPending: 1,
      })
    ).resolves.toBe('reserved');
    await expect(
      store.reserve(secondIntent(), {
        maximumBytes: 10_000,
        maximumObjects: 10,
        maximumPending: 1,
      })
    ).resolves.toBe('pending-count');
    await expect(
      store.reserve(secondIntent(), {
        maximumBytes: 10_000,
        maximumObjects: 1,
        maximumPending: 3,
      })
    ).resolves.toBe('object-count');
  });

  it('issues one token for the exact owner path and consumes one reservation', async () => {
    await store.reserve(intent(), {
      maximumBytes: 10_000,
      maximumObjects: 10,
      maximumPending: 3,
    });
    await expect(
      store.issue({
        id: INTENT_ID,
        ownerId: 'another-owner',
        pathname: intent().pathname,
        now: 2_000,
      })
    ).resolves.toBe(false);
    await expect(
      store.issue({
        id: INTENT_ID,
        ownerId: OWNER,
        pathname: `${intent().pathname}.attacker`,
        now: 2_000,
      })
    ).resolves.toBe(false);
    await expect(
      store.issue({
        id: INTENT_ID,
        ownerId: OWNER,
        pathname: intent().pathname,
        now: 2_000,
      })
    ).resolves.toBe(true);
    await expect(
      store.bindUpload({
        id: INTENT_ID,
        ownerId: OWNER,
        uploadId: 'upload-1',
        expiresAt: 20_000,
        now: 2_000,
      })
    ).resolves.toBe(true);
    await expect(
      store.issue({
        id: INTENT_ID,
        ownerId: OWNER,
        pathname: intent().pathname,
        now: 2_001,
      })
    ).resolves.toBe(false);
    await expect(
      store.markUploaded({
        id: INTENT_ID,
        ownerId: OWNER,
        takeId: TAKE_ID,
        byteSize: 100,
        now: 3_000,
      })
    ).resolves.toBe(true);
    await expect(
      store.finalize({ id: INTENT_ID, ownerId: OWNER, now: 4_000 })
    ).resolves.toBe(true);
    await expect(store.read(INTENT_ID)).resolves.toMatchObject({
      status: 'consumed',
      accountedBytes: 100,
      expiresAt: 20_000,
      uploadId: 'upload-1',
    });
    await expect(
      store.release({ id: INTENT_ID, ownerId: OWNER, now: 5_000 })
    ).resolves.toBe(true);
    await expect(store.read(INTENT_ID)).resolves.toMatchObject({
      status: 'deleted',
      accountedBytes: 100,
    });
    await expect(
      store.claimExpired({ now: 19_999, staleBefore: 10_000, limit: 1 })
    ).resolves.toEqual([]);
    const [deleted] = await store.claimExpired({
      now: 20_000,
      staleBefore: 10_000,
      limit: 1,
    });
    expect(deleted).toMatchObject({
      status: 'cleaning',
      cleanupFromStatus: 'deleted',
    });
    if (!deleted) throw new Error('expected a deleted intent claim');
    await expect(store.finalizeExpired(deleted)).resolves.toBe(true);
    await expect(store.read(INTENT_ID)).resolves.toBeNull();
  });

  it('rejects missing and expired upload intents', async () => {
    await expect(
      store.issue({
        id: INTENT_ID,
        ownerId: OWNER,
        pathname: intent().pathname,
        now: 1_000,
      })
    ).resolves.toBe(false);
    await store.reserve(intent({ expiresAt: 2_000 }), {
      maximumBytes: 750,
      maximumObjects: 1,
      maximumPending: 1,
    });
    await expect(
      store.issue({
        id: INTENT_ID,
        ownerId: OWNER,
        pathname: intent().pathname,
        now: 2_000,
      })
    ).resolves.toBe(false);
  });

  it('keeps expired quota reserved until orphan cleanup finishes', async () => {
    await store.reserve(intent({ expiresAt: 2_000 }), {
      maximumBytes: 750,
      maximumObjects: 1,
      maximumPending: 1,
    });
    const [claimed] = await store.claimExpired({
      now: 3_000,
      staleBefore: 2_500,
      limit: 1,
    });
    expect(claimed).toMatchObject({ status: 'cleaning' });
    await expect(
      store.reserve(secondIntent(), {
        maximumBytes: 750,
        maximumObjects: 1,
        maximumPending: 1,
      })
    ).resolves.toBe('pending-count');
    if (!claimed) throw new Error('expected an expired intent claim');
    await store.finalizeExpired(claimed);
    await expect(
      store.reserve(secondIntent(), {
        maximumBytes: 750,
        maximumObjects: 1,
        maximumPending: 1,
      })
    ).resolves.toBe('reserved');
  });
});
