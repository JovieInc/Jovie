import { z } from 'zod';

export const PHOTO_MAX_EDGE = 4096;
export const PHOTO_MAX_BODY_BYTES = 20_000_000;

const sha256 = z
  .string()
  .regex(/^[a-f0-9]{64}$/i)
  .transform(value => value.toLowerCase());
const timestamp = z.iso.datetime({ offset: true });
const dimension = z.number().int().min(1).max(PHOTO_MAX_EDGE);
const pgInteger = z.number().int().min(0).max(2_147_483_647);
const edit = z.strictObject({
  engine: z.literal('coreimage-auto/v1'),
  filters: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(128),
        params: z.record(
          z.string().max(128),
          z.union([
            z.number(),
            z.boolean(),
            z.string().max(256),
            z.array(z.number()).max(16),
          ])
        ),
      })
    )
    .max(64),
});
const cull = z.strictObject({
  rankerVersion: z.string().min(1).max(128),
  rank: pgInteger,
  aestheticsOverall: z.number().nullable(),
  isUtility: z.boolean(),
  faceCount: pgInteger,
  faceCaptureQuality: z.number().nullable(),
});

export const photoApprovalMeta = z.strictObject({
  clientAssetKey: sha256,
  originalSha256: sha256,
  editedSha256: sha256,
  capturedAt: timestamp,
  pixelWidth: dimension,
  pixelHeight: dimension,
  edit,
  cull,
  decidedAt: timestamp,
});

const verdictItem = z.strictObject({
  clientAssetKey: sha256,
  verdict: z.enum(['keep', 'pass', 'undo']),
  decidedAt: timestamp,
  cull,
  edit,
  viewedOriginal: z.boolean(),
  dwellMs: pgInteger,
});

// Accept the event array directly or as an items envelope.
const verdictItems = z.array(verdictItem).max(100);
export const photoVerdictBatch = z.union([
  verdictItems,
  z.strictObject({ items: verdictItems }).transform(({ items }) => items),
]);

export type PhotoApprovalMeta = z.infer<typeof photoApprovalMeta>;
export type PhotoVerdict = z.infer<typeof verdictItem>;

export const approvedPhotoRead = z.strictObject({
  cursor: z.uuid().optional(),
  includeLinks: z.boolean().optional(),
});
