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
