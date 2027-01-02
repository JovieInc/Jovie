import { sql as drizzleSql } from 'drizzle-orm';
import {
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  type JovieWorkMeasurement,
  type JovieWorkResult,
  type JovieWorkStepStatus,
  type JovieWorkWinProof,
} from '@/lib/activity/jovie-work-record';
import { creatorProfiles } from './profiles';

/**
 * The record behind one piece of Jovie Work (JOV-16929): why it was done,
 * which approval item it waited on, before and after, and one result.
 *
 * Append only, enforced by a trigger in the migration. A correction is the
 * next `revision` of the same `workItemId`; earlier revisions stay readable.
 * `approvalItemId` only points at the queue. Who said yes is always read from
 * `approval_queue_events` and never stored here.
 */
export const jovieWorkRecords = pgTable(
  'jovie_work_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorProfileId: uuid('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'cascade' }),
    /** The feed item id, such as `workflow:<id>`, or `growth:<key>`. */
    workItemId: text('work_item_id').notNull(),
    revision: integer('revision').notNull(),
    title: text('title').notNull(),
    stepStatus: text('step_status').$type<JovieWorkStepStatus>().notNull(),
    why: text('why').notNull(),
    approvalItemId: uuid('approval_item_id'),
    before: jsonb('before').$type<JovieWorkMeasurement>(),
    after: jsonb('after').$type<JovieWorkMeasurement>(),
    measureDueAt: timestamp('measure_due_at', { withTimezone: true }),
    winProof: jsonb('win_proof').$type<JovieWorkWinProof>(),
    result: text('result').$type<JovieWorkResult>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => [
    uniqueIndex('jovie_work_records_revision_unique').on(
      table.creatorProfileId,
      table.workItemId,
      table.revision
    ),
    check(
      'jovie_work_records_revision_check',
      drizzleSql`${table.revision} > 0`
    ),
    check(
      'jovie_work_records_step_status_check',
      drizzleSql`${table.stepStatus} IN ('done', 'failed', 'blocked')`
    ),
    check(
      'jovie_work_records_result_check',
      drizzleSql`${table.result} IN ('win', 'changed', 'no_change', 'worse', 'waiting', 'cant_tell')`
    ),
    check(
      'jovie_work_records_measured_check',
      drizzleSql`${table.result} IN ('waiting', 'cant_tell') OR (${table.stepStatus} = 'done' AND ${table.before} IS NOT NULL AND ${table.after} IS NOT NULL)`
    ),
    check(
      'jovie_work_records_waiting_check',
      drizzleSql`${table.result} <> 'waiting' OR ${table.measureDueAt} IS NOT NULL`
    ),
    check(
      'jovie_work_records_win_check',
      drizzleSql`${table.result} <> 'win' OR ${table.winProof} IS NOT NULL`
    ),
  ]
).enableRLS();

export type JovieWorkRecordRow = typeof jovieWorkRecords.$inferSelect;
