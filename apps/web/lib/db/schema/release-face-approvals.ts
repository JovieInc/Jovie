import { integer, jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { FaceApprovals } from '@/lib/releases/face-approvals';
import { discogReleases } from './content';

export const releaseFaceApprovals = pgTable('release_face_approvals', {
  releaseId: uuid('release_id')
    .primaryKey()
    .references(() => discogReleases.id, { onDelete: 'cascade' }),
  faces: jsonb('faces').$type<FaceApprovals>().notNull(),
  revision: integer('revision').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});
