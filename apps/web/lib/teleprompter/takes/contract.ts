import { z } from 'zod';
import { RECORDABLE_VIDEO_KINDS } from '../types';

/**
 * Private teleprompter takes.
 *
 * Takes are raw face-to-camera footage, so they never use the public
 * account-video path (uploadRecordableVideo). Video and a server-written
 * metadata sidecar live under one owner prefix in a private Cloudflare R2
 * bucket, readable only through links the owner-checked media route signs.
 */
export const TELEPROMPTER_TAKE_SCHEMA_VERSION = 1 as const;
export const TELEPROMPTER_TAKE_MAX_BYTES = 750 * 1024 * 1024;
export const TELEPROMPTER_TAKE_MAX_DURATION_MS = 20 * 60 * 1000;
/**
 * Ship now: reserve at most 5 GiB, 50 objects, and three pending uploads per
 * account; expire abandoned intents after two hours and cap listing at five
 * provider pages.
 * Re-evaluate when: legitimate users approach any bound or storage telemetry
 * establishes a materially lower safe envelope.
 * Then: tune these canonical values together without removing durable
 * admission or bounded cleanup.
 */
export const TELEPROMPTER_TAKE_STORAGE_QUOTA_BYTES = 5 * 1024 * 1024 * 1024;
export const TELEPROMPTER_TAKE_MAX_PENDING_UPLOADS = 3;
export const TELEPROMPTER_TAKE_MAX_STORED_OBJECTS = 50;
export const TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS = 2 * 60 * 60 * 1000;
export const TELEPROMPTER_TAKE_TOKEN_EXPIRY_GRACE_MS = 5 * 60 * 1000;
export const TELEPROMPTER_TAKE_CLEANUP_BATCH_SIZE = 500;
export const TELEPROMPTER_TAKE_LIST_MAX_PAGES = 5;
/** Every part but the last is this size. R2 needs at least 5 MiB. */
export const TELEPROMPTER_TAKE_PART_BYTES = 16 * 1024 * 1024;
/** Upload links stay usable for as long as their intent holds the space. */
export const TELEPROMPTER_TAKE_UPLOAD_LINK_TTL_MS =
  TELEPROMPTER_TAKE_UPLOAD_INTENT_TTL_MS -
  TELEPROMPTER_TAKE_TOKEN_EXPIRY_GRACE_MS;
/** Outlasts the longest take, so seeking late in a video still works. */
export const TELEPROMPTER_TAKE_PLAYBACK_LINK_TTL_MS =
  TELEPROMPTER_TAKE_MAX_DURATION_MS + 10 * 60 * 1000;
export const TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES = [
  'video/webm',
  'video/mp4',
] as const;
export const TELEPROMPTER_TAKE_UPLOAD_TOKEN_PATH =
  '/api/teleprompter/takes/upload-token';
export const TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH =
  '/api/webhooks/blob/teleprompter-takes';
export const TELEPROMPTER_TAKES_PATH = '/api/teleprompter/takes';

export type TeleprompterTakeContentType =
  (typeof TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES)[number];

/** Every owner's takes, for counting across accounts. */
export const TELEPROMPTER_TAKES_ROOT = 'jovie/teleprompter/takes/';

const OWNER_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;
const TAKE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isTeleprompterTakeId(value: string): boolean {
  return TAKE_ID.test(value);
}

export function teleprompterTakeBlobPrefix(ownerId: string): string {
  if (!OWNER_SEGMENT.test(ownerId)) {
    throw new Error('invalid-take-owner');
  }
  return `${TELEPROMPTER_TAKES_ROOT}${ownerId}/`;
}

export function teleprompterTakeExtension(
  contentType: TeleprompterTakeContentType
): 'webm' | 'mp4' {
  return contentType === 'video/mp4' ? 'mp4' : 'webm';
}

export function teleprompterTakeVideoPath(
  ownerId: string,
  takeId: string,
  contentType: TeleprompterTakeContentType
): string {
  if (!isTeleprompterTakeId(takeId)) throw new Error('invalid-take-id');
  return `${teleprompterTakeBlobPrefix(ownerId)}${takeId}.${teleprompterTakeExtension(contentType)}`;
}

export function teleprompterTakeMetadataPath(
  ownerId: string,
  takeId: string
): string {
  if (!isTeleprompterTakeId(takeId)) throw new Error('invalid-take-id');
  return `${teleprompterTakeBlobPrefix(ownerId)}${takeId}.json`;
}

/**
 * The durable intent and upload links only authorize
 * `<prefix>/<uuid>.<webm|mp4>`, so a client cannot write metadata, overwrite
 * another owner's take, or choose the persisted take id.
 */
export function isOwnedTakeVideoPath(
  ownerId: string,
  pathname: string
): boolean {
  let prefix: string;
  try {
    prefix = teleprompterTakeBlobPrefix(ownerId);
  } catch {
    return false;
  }
  if (!pathname.startsWith(prefix)) return false;
  const rest = pathname.slice(prefix.length);
  const match = /^([0-9a-f-]{36})\.(webm|mp4)$/.exec(rest);
  return Boolean(match?.[1] && isTeleprompterTakeId(match[1]));
}

export const TeleprompterTakeSourceSchema = z.enum(['script', 'answer']);
export type TeleprompterTakeSource = z.infer<
  typeof TeleprompterTakeSourceSchema
>;

export const SaveTeleprompterTakeSchema = z
  .object({
    uploadIntentId: z.string().uuid(),
    takeId: z.string().regex(TAKE_ID),
    contentType: z.enum(TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES),
    byteSize: z.number().int().positive().max(TELEPROMPTER_TAKE_MAX_BYTES),
    durationMs: z
      .number()
      .int()
      .positive()
      .max(TELEPROMPTER_TAKE_MAX_DURATION_MS),
    takeNumber: z.number().int().min(1).max(999),
    title: z.string().trim().min(1).max(120),
    kind: z.enum(RECORDABLE_VIDEO_KINDS),
    source: TeleprompterTakeSourceSchema,
    script: z.string().trim().max(1200).optional(),
    question: z.string().trim().max(300).optional(),
    profileId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export type SaveTeleprompterTakeInput = z.infer<
  typeof SaveTeleprompterTakeSchema
>;

export const StartTeleprompterTakeUploadSchema = z
  .object({
    pathname: z.string().min(1),
    byteSize: z.number().int().positive().max(TELEPROMPTER_TAKE_MAX_BYTES),
  })
  .strict();

/** One upload link per part, in order. Each link writes only its own part. */
export interface TeleprompterTakeUploadParts {
  readonly partBytes: number;
  readonly partUrls: readonly string[];
}

export const UpdateTeleprompterTakeSchema = z
  .object({ kept: z.boolean() })
  .strict();

export const TeleprompterTakeRecordSchema = z.object({
  schemaVersion: z.literal(TELEPROMPTER_TAKE_SCHEMA_VERSION),
  takeId: z.string().regex(TAKE_ID),
  videoPathname: z.string().min(1),
  uploadIntentId: z.string().uuid().optional(),
  contentType: z.enum(TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES),
  byteSize: z.number().int().positive(),
  durationMs: z.number().int().positive(),
  takeNumber: z.number().int().min(1),
  title: z.string().min(1),
  kind: z.enum(RECORDABLE_VIDEO_KINDS),
  source: TeleprompterTakeSourceSchema,
  script: z.string().optional(),
  question: z.string().optional(),
  profileId: z.string().optional(),
  kept: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export type TeleprompterTakeRecord = z.infer<
  typeof TeleprompterTakeRecordSchema
>;

/** What the browser gets back. Paths stay server-side; media goes through the owner-checked route. */
export interface TeleprompterTakeSummary {
  readonly takeId: string;
  readonly takeNumber: number;
  readonly title: string;
  readonly kind: TeleprompterTakeRecord['kind'];
  readonly source: TeleprompterTakeSource;
  readonly question?: string;
  readonly durationMs: number;
  readonly kept: boolean;
  readonly createdAt: string;
  readonly mediaUrl: string;
}

export function teleprompterTakeMediaUrl(takeId: string): string {
  return `${TELEPROMPTER_TAKES_PATH}/${takeId}/media`;
}

export function toTeleprompterTakeSummary(
  record: TeleprompterTakeRecord
): TeleprompterTakeSummary {
  return {
    takeId: record.takeId,
    takeNumber: record.takeNumber,
    title: record.title,
    kind: record.kind,
    source: record.source,
    ...(record.question ? { question: record.question } : {}),
    durationMs: record.durationMs,
    kept: record.kept,
    createdAt: record.createdAt,
    mediaUrl: teleprompterTakeMediaUrl(record.takeId),
  };
}
