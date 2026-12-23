import 'server-only';

import type {
  TeleprompterUploadIntent,
  TeleprompterUploadIntentStore,
  UploadIntentLimits,
} from './upload-intent-store';

const pendingStatuses = new Set<TeleprompterUploadIntent['status']>([
  'pending',
  'issued',
  'uploaded',
  'cleaning',
]);

const cleanupStatuses = new Set<TeleprompterUploadIntent['status']>([
  ...pendingStatuses,
  'deleted',
]);

function countsAsPending(intent: TeleprompterUploadIntent): boolean {
  return (
    pendingStatuses.has(intent.status) &&
    !(intent.status === 'cleaning' && intent.cleanupFromStatus === 'deleted')
  );
}

/** Intentional non-production memory store; production selects durable Redis. */
export class MemoryTeleprompterUploadIntentStore
  implements TeleprompterUploadIntentStore
{
  private readonly intents = new Map<string, TeleprompterUploadIntent>();

  async reserve(intent: TeleprompterUploadIntent, limits: UploadIntentLimits) {
    const owned = [...this.intents.values()].filter(
      candidate => candidate.ownerId === intent.ownerId
    );
    const pending = owned.filter(countsAsPending).length;
    if (pending >= limits.maximumPending) return 'pending-count' as const;
    if (owned.length >= limits.maximumObjects) return 'object-count' as const;
    const bytes = owned.reduce(
      (total, candidate) => total + candidate.accountedBytes,
      0
    );
    if (bytes + intent.accountedBytes > limits.maximumBytes) {
      return 'storage-quota' as const;
    }
    this.intents.set(intent.id, intent);
    return 'reserved' as const;
  }

  async read(id: string) {
    return this.intents.get(id) ?? null;
  }

  async issue(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly pathname: string;
    readonly now: number;
  }) {
    const intent = this.intents.get(input.id);
    if (
      !intent ||
      intent.ownerId !== input.ownerId ||
      intent.pathname !== input.pathname ||
      intent.status !== 'pending' ||
      intent.expiresAt <= input.now
    ) {
      return false;
    }
    this.intents.set(input.id, {
      ...intent,
      status: 'issued',
      issuedAt: input.now,
      updatedAt: input.now,
    });
    return true;
  }

  async markUploaded(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly takeId: string;
    readonly byteSize: number;
    readonly now: number;
  }) {
    const intent = this.intents.get(input.id);
    if (
      !intent ||
      intent.ownerId !== input.ownerId ||
      intent.takeId !== input.takeId ||
      intent.expiresAt <= input.now
    ) {
      return false;
    }
    if (intent.status === 'consumed') {
      return intent.actualBytes === input.byteSize;
    }
    if (intent.status !== 'issued' && intent.status !== 'uploaded')
      return false;
    if (intent.status === 'uploaded' && intent.actualBytes !== input.byteSize) {
      return false;
    }
    this.intents.set(input.id, {
      ...intent,
      status: 'uploaded',
      accountedBytes: input.byteSize,
      actualBytes: input.byteSize,
      updatedAt: input.now,
    });
    return true;
  }

  async bindUpload(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly uploadId: string;
    readonly expiresAt: number;
    readonly now: number;
  }) {
    const intent = this.intents.get(input.id);
    if (
      !intent ||
      intent.ownerId !== input.ownerId ||
      intent.status !== 'issued'
    ) {
      return false;
    }
    this.intents.set(input.id, {
      ...intent,
      uploadId: input.uploadId,
      expiresAt: Math.max(intent.expiresAt, input.expiresAt),
      updatedAt: input.now,
    });
    return true;
  }

  async finalize(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: number;
  }) {
    const intent = this.intents.get(input.id);
    if (!intent || intent.ownerId !== input.ownerId) return false;
    if (intent.status === 'consumed') return true;
    if (intent.status !== 'uploaded') return false;
    this.intents.set(input.id, {
      ...intent,
      status: 'consumed',
      updatedAt: input.now,
    });
    return true;
  }

  async release(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: number;
  }) {
    const intent = this.intents.get(input.id);
    if (!intent) return true;
    if (intent.ownerId !== input.ownerId) {
      return false;
    }
    if (intent.status === 'deleted') return true;
    if (intent.status !== 'consumed') return false;
    this.intents.set(input.id, {
      ...intent,
      status: 'deleted',
      updatedAt: input.now,
    });
    return true;
  }

  async claimExpired(input: {
    readonly now: number;
    readonly staleBefore: number;
    readonly limit: number;
    readonly ownerKey?: string;
  }) {
    const claimed: TeleprompterUploadIntent[] = [];
    for (const intent of this.intents.values()) {
      if (claimed.length >= input.limit) break;
      if (input.ownerKey && intent.ownerKey !== input.ownerKey) continue;
      const staleCleaning =
        intent.status === 'cleaning' && intent.updatedAt <= input.staleBefore;
      const expirable =
        intent.status !== 'cleaning' &&
        cleanupStatuses.has(intent.status) &&
        intent.expiresAt <= input.now;
      if (!staleCleaning && !expirable) continue;
      const cleaning: TeleprompterUploadIntent = {
        ...intent,
        status: 'cleaning',
        cleanupFromStatus: intent.cleanupFromStatus ?? intent.status,
        updatedAt: input.now,
      };
      this.intents.set(intent.id, cleaning);
      claimed.push(cleaning);
    }
    return claimed;
  }

  async finalizeExpired(intent: TeleprompterUploadIntent) {
    const current = this.intents.get(intent.id);
    if (!current || current.status !== 'cleaning') return false;
    this.intents.delete(intent.id);
    return true;
  }

  clear(): void {
    this.intents.clear();
  }
}
