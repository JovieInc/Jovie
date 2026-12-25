import 'server-only';

import { z } from 'zod';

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
