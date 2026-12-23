import 'server-only';

import type { Redis } from '@upstash/redis';
import { z } from 'zod';
import {
  BIND_UPLOAD_SCRIPT,
  CLAIM_EXPIRED_UPLOAD_INTENTS_SCRIPT,
  FINALIZE_EXPIRED_UPLOAD_INTENT_SCRIPT,
  FINALIZE_UPLOAD_INTENT_SCRIPT,
  ISSUE_UPLOAD_INTENT_SCRIPT,
  MARK_UPLOAD_STORED_SCRIPT,
  RELEASE_UPLOAD_INTENT_SCRIPT,
  RESERVE_UPLOAD_INTENT_SCRIPT,
} from './upload-intent-scripts';

const IntentStatusSchema = z.enum([
  'pending',
  'issued',
  'uploaded',
  'consumed',
  'deleted',
  'cleaning',
]);

export const TeleprompterUploadIntentSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().min(1),
  ownerKey: z.string().length(64),
  takeId: z.string().uuid(),
  pathname: z.string().min(1),
  contentType: z.enum(['video/webm', 'video/mp4']),
  status: IntentStatusSchema,
  accountedBytes: z.number().int().nonnegative(),
  actualBytes: z.number().int().positive().optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
  issuedAt: z.number().int().nonnegative().optional(),
  /** Storage's id for the unfinished upload, needed to finish or discard it. */
  uploadId: z.string().min(1).optional(),
  cleanupFromStatus: IntentStatusSchema.optional(),
});

export type TeleprompterUploadIntent = z.infer<
  typeof TeleprompterUploadIntentSchema
>;

export type UploadIntentAdmission =
  | 'reserved'
  | 'storage-quota'
  | 'object-count'
  | 'pending-count';

export interface UploadIntentLimits {
  readonly maximumBytes: number;
  readonly maximumObjects: number;
  readonly maximumPending: number;
}

export interface TeleprompterUploadIntentStore {
  reserve(
    intent: TeleprompterUploadIntent,
    limits: UploadIntentLimits
  ): Promise<UploadIntentAdmission>;
  read(id: string): Promise<TeleprompterUploadIntent | null>;
  issue(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly pathname: string;
    readonly now: number;
  }): Promise<boolean>;
  bindUpload(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly uploadId: string;
    readonly expiresAt: number;
    readonly now: number;
  }): Promise<boolean>;
  markUploaded(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly takeId: string;
    readonly byteSize: number;
    readonly now: number;
  }): Promise<boolean>;
  finalize(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: number;
  }): Promise<boolean>;
  release(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: number;
  }): Promise<boolean>;
  claimExpired(input: {
    readonly now: number;
    readonly staleBefore: number;
    readonly limit: number;
    readonly ownerKey?: string;
  }): Promise<TeleprompterUploadIntent[]>;
  finalizeExpired(intent: TeleprompterUploadIntent): Promise<boolean>;
}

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

const PREFIX = 'teleprompter:upload-intents:v1';
const intentKey = (id: string) => `${PREFIX}:intent:${id}`;
const ownerCountersKey = (ownerKey: string) =>
  `${PREFIX}:owner:${ownerKey}:counters`;
const ownerExpirationsKey = (ownerKey: string) =>
  `${PREFIX}:owner:${ownerKey}:expirations`;
const globalExpirationsKey = `${PREFIX}:expirations`;

function parseIntent(value: unknown): TeleprompterUploadIntent | null {
  try {
    const decoded = typeof value === 'string' ? JSON.parse(value) : value;
    const parsed = TeleprompterUploadIntentSchema.safeParse(decoded);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export class RedisTeleprompterUploadIntentStore
  implements TeleprompterUploadIntentStore
{
  constructor(private readonly redis: Redis) {}

  async reserve(intent: TeleprompterUploadIntent, limits: UploadIntentLimits) {
    const result = await this.redis.eval<string[], number>(
      RESERVE_UPLOAD_INTENT_SCRIPT,
      [
        intentKey(intent.id),
        ownerCountersKey(intent.ownerKey),
        globalExpirationsKey,
        ownerExpirationsKey(intent.ownerKey),
      ],
      [
        JSON.stringify(intent),
        String(limits.maximumBytes),
        String(intent.accountedBytes),
        String(limits.maximumObjects),
        String(limits.maximumPending),
        String(intent.expiresAt),
        intent.id,
      ]
    );
    if (result === 1) return 'reserved';
    if (result === 2) return 'storage-quota';
    if (result === 3) return 'object-count';
    return 'pending-count';
  }

  async read(id: string) {
    return parseIntent(await this.redis.get<unknown>(intentKey(id)));
  }

  async issue(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly pathname: string;
    readonly now: number;
  }) {
    return (
      (await this.redis.eval<string[], number>(
        ISSUE_UPLOAD_INTENT_SCRIPT,
        [intentKey(input.id)],
        [input.ownerId, input.pathname, String(input.now)]
      )) === 1
    );
  }

  async markUploaded(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly takeId: string;
    readonly byteSize: number;
    readonly now: number;
  }) {
    const intent = await this.read(input.id);
    if (!intent) return false;
    return (
      (await this.redis.eval<string[], number>(
        MARK_UPLOAD_STORED_SCRIPT,
        [intentKey(input.id), ownerCountersKey(intent.ownerKey)],
        [input.ownerId, input.takeId, String(input.byteSize), String(input.now)]
      )) === 1
    );
  }

  async bindUpload(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly uploadId: string;
    readonly expiresAt: number;
    readonly now: number;
  }) {
    const intent = await this.read(input.id);
    if (!intent) return false;
    return (
      (await this.redis.eval<string[], number>(
        BIND_UPLOAD_SCRIPT,
        [
          intentKey(input.id),
          globalExpirationsKey,
          ownerExpirationsKey(intent.ownerKey),
        ],
        [
          input.ownerId,
          String(input.expiresAt),
          String(input.now),
          input.uploadId,
        ]
      )) === 1
    );
  }

  async finalize(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: number;
  }) {
    const intent = await this.read(input.id);
    if (!intent) return false;
    return (
      (await this.redis.eval<string[], number>(
        FINALIZE_UPLOAD_INTENT_SCRIPT,
        [
          intentKey(input.id),
          ownerCountersKey(intent.ownerKey),
          globalExpirationsKey,
          ownerExpirationsKey(intent.ownerKey),
        ],
        [input.ownerId, String(input.now)]
      )) === 1
    );
  }

  async release(input: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: number;
  }) {
    const intent = await this.read(input.id);
    if (!intent) return true;
    return (
      (await this.redis.eval<string[], number>(
        RELEASE_UPLOAD_INTENT_SCRIPT,
        [
          intentKey(input.id),
          ownerCountersKey(intent.ownerKey),
          globalExpirationsKey,
          ownerExpirationsKey(intent.ownerKey),
        ],
        [input.ownerId, String(input.now)]
      )) === 1
    );
  }

  async claimExpired(input: {
    readonly now: number;
    readonly staleBefore: number;
    readonly limit: number;
    readonly ownerKey?: string;
  }) {
    const rows = await this.redis.eval<string[], string[]>(
      CLAIM_EXPIRED_UPLOAD_INTENTS_SCRIPT,
      [
        input.ownerKey
          ? ownerExpirationsKey(input.ownerKey)
          : globalExpirationsKey,
      ],
      [
        String(input.now),
        String(input.staleBefore),
        String(input.limit),
        `${PREFIX}:intent:`,
      ]
    );
    return rows.flatMap(row => {
      const intent = parseIntent(row);
      return intent ? [intent] : [];
    });
  }

  async finalizeExpired(intent: TeleprompterUploadIntent) {
    return (
      (await this.redis.eval<string[], number>(
        FINALIZE_EXPIRED_UPLOAD_INTENT_SCRIPT,
        [
          intentKey(intent.id),
          ownerCountersKey(intent.ownerKey),
          globalExpirationsKey,
          ownerExpirationsKey(intent.ownerKey),
        ],
        []
      )) === 1
    );
  }
}
