/**
 * Jovie work feed validation schemas.
 *
 * Schemas for GET /api/dashboard/jovie-work/recent requests.
 */

import { z } from 'zod';
import { JOVIE_WORK_RESULTS } from '@/lib/activity/jovie-work-record';
import { activityRangeSchema } from './activity';

export const recentJovieWorkQuerySchema = z.object({
  profileId: z.string().uuid().optional(),
  phase: z.enum(['completed']).optional(),
  limit: z.preprocess(
    val => Number(val ?? 20),
    z.number().int().min(1).max(50)
  ),
  range: activityRangeSchema.optional().default('7d'),
  /** Adds each item's record and the count of every result. */
  include: z.enum(['record']).optional(),
  /** Only work that ended this way. Implies `include=record`. */
  result: z.enum(JOVIE_WORK_RESULTS).optional(),
});

export type RecentJovieWorkQueryParams = z.infer<
  typeof recentJovieWorkQuerySchema
>;
