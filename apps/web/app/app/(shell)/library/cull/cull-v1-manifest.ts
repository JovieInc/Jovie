import { z } from 'zod';

export const CULL_MANIFEST_SCHEMA = 'jovie.cull.v1';
export const CULL_MANIFEST_MAX_PHOTOS = 200;

const score = z.number().finite();

export const cullPhotoSchema = z.strictObject({
  id: z.string().min(1).max(96),
  source_path: z.string().min(1).max(512),
  created: z.iso.datetime({ offset: true }),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
  score: z.number().finite().min(0).max(100),
  tier: z.enum(['keeper', 'maybe', 'reject']),
  signals: z.strictObject({
    sharpness: score,
    exposure: score,
    noise: score,
    composition: score,
    structure: score,
    faces: score,
    face_sharp: score,
  }),
  duplicate_of: z.string().max(96).nullable(),
  group_id: z.string().max(96).nullable(),
  reasons: z.array(z.string().max(200)).max(24),
  user_decision: z.string().max(32).nullable(),
});

export const cullManifestSchema = z.strictObject({
  schema: z.literal(CULL_MANIFEST_SCHEMA),
  photos: z.array(cullPhotoSchema).max(CULL_MANIFEST_MAX_PHOTOS),
});

export type CullPhoto = z.infer<typeof cullPhotoSchema>;
export type CullManifest = z.infer<typeof cullManifestSchema>;
