import { sql as drizzleSql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  FLEET_RUN_EVENT_KINDS,
  FLEET_RUN_STATES,
} from '@/lib/fleet-ledger/contract';
import { users } from './auth';

/**
 * One fleet run ledger (JOV-17527).
 *
 * Every agent run in the company (Summer, lanes, PR swarm, captain watchdog,
 * Golden Path, goal loops, GitHub workflows) writes a start, its steps and one
 * terminal state here, so a run that died can be told apart from one still
 * working. `agent_runs` stays the creator-scoped audit for in-product agents;
 * this table is not user-scoped (`userId` is set only when a run acts for a
 * creator).
 *
 * - `(agent, idempotencyKey)` is the trigger identity: a second start for the
 *   same trigger is a retry (`attempts` + 1), never a second run.
 * - `runKey` is the caller's id for the current attempt; steps and the
 *   terminal write must name it, so a stale attempt cannot close a newer one.
 * - `deadlineAt` is required. A durable workflow sleeps until it and opens
 *   one repair run if the run is still non-terminal.
 */
export const fleetRuns = pgTable(
  'fleet_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agent: text('agent').notNull(),
    runKey: text('run_key').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    triggerKind: text('trigger_kind').notNull(),
    triggerEventId: text('trigger_event_id'),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    parentRunId: uuid('parent_run_id').references(
      (): AnyPgColumn => fleetRuns.id,
      { onDelete: 'set null' }
    ),
    state: text('state').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }).notNull(),
    deadlineExceededAt: timestamp('deadline_exceeded_at', {
      withTimezone: true,
    }),
    model: text('model'),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 })
      .notNull()
      .default('0'),
    inferenceCalls: integer('inference_calls').notNull().default(0),
    toolCalls: integer('tool_calls').notNull().default(0),
    error: text('error'),
    metadata: jsonb('metadata').notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    lastEventAt: timestamp('last_event_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  table => [
    uniqueIndex('fleet_runs_agent_idempotency_key_uniq').on(
      table.agent,
      table.idempotencyKey
    ),
    index('fleet_runs_agent_created_at_idx').on(table.agent, table.createdAt),
    index('fleet_runs_open_deadline_idx')
      .on(table.deadlineAt)
      .where(drizzleSql`${table.state} IN ('queued', 'running')`),
    index('fleet_runs_parent_run_id_idx').on(table.parentRunId),
    check(
      'fleet_runs_state_check',
      drizzleSql.raw(
        `state IN (${FLEET_RUN_STATES.map(s => `'${s}'`).join(', ')})`
      )
    ),
    check(
      'fleet_runs_counts_check',
      drizzleSql`${table.attempts} >= 0 AND ${table.inferenceCalls} >= 0 AND ${table.toolCalls} >= 0`
    ),
  ]
);

/**
 * Append-only events for one fleet run. `eventKey` is the caller's id for
 * the event, so a retried write is a no-op and counters never double-count.
 */
export const fleetRunEvents = pgTable(
  'fleet_run_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => fleetRuns.id, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    kind: text('kind').notNull(),
    runKey: text('run_key').notNull(),
    name: text('name'),
    inferenceCalls: integer('inference_calls').notNull().default(0),
    toolCalls: integer('tool_calls').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 })
      .notNull()
      .default('0'),
    data: jsonb('data').notNull().default({}),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  table => [
    uniqueIndex('fleet_run_events_run_event_key_uniq').on(
      table.runId,
      table.eventKey
    ),
    index('fleet_run_events_run_occurred_at_idx').on(
      table.runId,
      table.occurredAt
    ),
    check(
      'fleet_run_events_kind_check',
      drizzleSql.raw(
        `kind IN (${FLEET_RUN_EVENT_KINDS.map(k => `'${k}'`).join(', ')})`
      )
    ),
  ]
);

export type FleetRunRow = typeof fleetRuns.$inferSelect;
export type NewFleetRunRow = typeof fleetRuns.$inferInsert;
export type FleetRunEventRow = typeof fleetRunEvents.$inferSelect;
