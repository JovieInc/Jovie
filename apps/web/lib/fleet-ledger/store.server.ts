import 'server-only';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  type FleetRunRow,
  fleetRunEvents,
  fleetRuns,
} from '@/lib/db/schema/fleet-runs';
import {
  deadlineError,
  decideEvent,
  decideStart,
  FLEET_LEDGER_LIMITS,
  FLEET_REPAIR_AGENT,
  FLEET_REPAIR_DEADLINE_MS,
  type FleetRunEventInput,
  type FleetRunStartInput,
  isTerminalState,
} from './contract';

/** Atomic ledger writes act as the ledger itself, never as a request user. */
const LEDGER_ACTOR = 'fleet-ledger';
const ATOMIC = {
  actorId: LEDGER_ACTOR,
  system: true,
  retry: 'serialization',
} as const;

type Tx = Parameters<Parameters<typeof runAtomicDbOperation>[0]>[0];

/** A deadline the caller must arm with the durable deadline workflow. */
export interface FleetRunDeadline {
  readonly runId: string;
  readonly attempt: number;
  readonly deadlineAt: string;
}

export type FleetRunWriteResult =
  | {
      readonly ok: true;
      readonly outcome:
        | 'created'
        | 'retried'
        | 'replayed'
        | 'duplicate'
        | 'applied'
        | 'recorded';
      readonly runId: string;
      readonly state: string;
      readonly attempts: number;
      readonly deadline: FleetRunDeadline | null;
    }
  | {
      readonly ok: false;
      readonly status: 404 | 409 | 422 | 429;
      readonly code: string;
    };

function money(value: number): string {
  return value.toFixed(6);
}

async function insertEvent(
  tx: Tx,
  runId: string,
  event: {
    eventKey: string;
    kind: string;
    runKey: string;
    name?: string | null;
    inferenceCalls?: number;
    toolCalls?: number;
    costUsd?: number;
    data?: Record<string, unknown>;
    occurredAt: Date;
  }
): Promise<boolean> {
  const inserted = await tx
    .insert(fleetRunEvents)
    .values({
      runId,
      eventKey: event.eventKey,
      kind: event.kind,
      runKey: event.runKey,
      name: event.name ?? null,
      inferenceCalls: event.inferenceCalls ?? 0,
      toolCalls: event.toolCalls ?? 0,
      costUsd: money(event.costUsd ?? 0),
      data: event.data ?? {},
      occurredAt: event.occurredAt,
    })
    .onConflictDoNothing()
    .returning({ id: fleetRunEvents.id });
  return inserted.length > 0;
}

function ok(
  outcome: Extract<FleetRunWriteResult, { ok: true }>['outcome'],
  run: Pick<FleetRunRow, 'id' | 'state' | 'attempts' | 'deadlineAt'>,
  armDeadline: boolean
): FleetRunWriteResult {
  return {
    ok: true,
    outcome,
    runId: run.id,
    state: run.state,
    attempts: run.attempts,
    deadline: armDeadline
      ? {
          runId: run.id,
          attempt: run.attempts,
          deadlineAt: run.deadlineAt.toISOString(),
        }
      : null,
  };
}

async function start(
  tx: Tx,
  input: FleetRunStartInput,
  now: Date
): Promise<FleetRunWriteResult> {
  const deadlineAt = new Date(input.deadlineAt);
  const occurredAt = new Date(input.occurredAt);
  const [existing] = await tx
    .select()
    .from(fleetRuns)
    .where(
      and(
        eq(fleetRuns.agent, input.agent),
        eq(fleetRuns.idempotencyKey, input.idempotencyKey)
      )
    )
    .for('update');
  const decision = decideStart(existing ?? null, input.runKey);
  // A replayed start re-arms the deadline: the first arm may have failed
  // after commit, and a second watcher is harmless (expiry is idempotent).
  if (decision.action === 'replay' && existing)
    return ok('replayed', existing, !isTerminalState(existing.state));
  if (decision.action === 'duplicate' && existing)
    return ok('duplicate', existing, false);
  const invalid = deadlineError(deadlineAt, now);
  if (invalid) return { ok: false, status: 422, code: invalid };
  const fields = {
    runKey: input.runKey,
    triggerKind: input.triggerKind,
    triggerEventId: input.triggerEventId ?? null,
    state: 'running',
    deadlineAt,
    deadlineExceededAt: null,
    model: input.model ?? null,
    error: null,
    metadata: input.metadata,
    startedAt: occurredAt,
    finishedAt: null,
    lastEventAt: occurredAt,
    updatedAt: now,
  };
  let run: FleetRunRow | undefined;
  if (decision.action === 'retry' && existing) {
    [run] = await tx
      .update(fleetRuns)
      .set({ ...fields, attempts: existing.attempts + 1 })
      .where(eq(fleetRuns.id, existing.id))
      .returning();
  } else {
    [run] = await tx
      .insert(fleetRuns)
      .values({
        ...fields,
        agent: input.agent,
        idempotencyKey: input.idempotencyKey,
        parentRunId: input.parentRunId ?? null,
        attempts: 1,
      })
      .returning();
  }
  if (!run) throw new Error('fleet run start wrote no row');
  await insertEvent(tx, run.id, {
    eventKey: input.eventKey,
    kind: 'start',
    runKey: input.runKey,
    data: { attempt: run.attempts },
    occurredAt,
  });
  return ok(decision.action === 'retry' ? 'retried' : 'created', run, true);
}

async function advance(
  tx: Tx,
  input: Exclude<FleetRunEventInput, FleetRunStartInput>,
  now: Date
): Promise<FleetRunWriteResult> {
  const [run] = await tx
    .select()
    .from(fleetRuns)
    .where(
      and(
        eq(fleetRuns.agent, input.agent),
        eq(fleetRuns.idempotencyKey, input.idempotencyKey)
      )
    )
    .for('update');
  if (!run) return { ok: false, status: 404, code: 'run_not_found' };
  const decision = decideEvent(run, input);
  if (decision.action === 'reject')
    return { ok: false, status: 409, code: decision.code };
  if (input.kind === 'step') {
    const [{ count }] = await tx
      .select({ count: drizzleSql<number>`count(*)::int` })
      .from(fleetRunEvents)
      .where(eq(fleetRunEvents.runId, run.id));
    if (count >= FLEET_LEDGER_LIMITS.maxEventsPerRun)
      return { ok: false, status: 429, code: 'event_limit' };
  }
  const occurredAt = new Date(input.occurredAt);
  const fresh = await insertEvent(tx, run.id, {
    eventKey: input.eventKey,
    kind: input.kind,
    runKey: input.runKey,
    name: input.kind === 'step' ? input.name : null,
    inferenceCalls: input.inferenceCalls,
    toolCalls: input.toolCalls,
    costUsd: input.costUsd,
    data:
      input.kind === 'finish' && input.error
        ? { ...input.data, error: input.error }
        : input.data,
    occurredAt,
  });
  if (!fresh) return ok('replayed', run, false);
  const [updated] = await tx
    .update(fleetRuns)
    .set({
      inferenceCalls: drizzleSql`${fleetRuns.inferenceCalls} + ${input.inferenceCalls}`,
      toolCalls: drizzleSql`${fleetRuns.toolCalls} + ${input.toolCalls}`,
      costUsd: drizzleSql`${fleetRuns.costUsd} + ${money(input.costUsd)}::numeric`,
      lastEventAt: occurredAt,
      updatedAt: now,
      ...(decision.action === 'apply'
        ? input.kind === 'finish'
          ? {
              state: decision.state,
              finishedAt: occurredAt,
              error: input.error ?? null,
            }
          : { state: decision.state }
        : {}),
    })
    .where(eq(fleetRuns.id, run.id))
    .returning();
  if (!updated) throw new Error('fleet run update wrote no row');
  return ok(
    decision.action === 'apply' ? 'applied' : 'recorded',
    updated,
    false
  );
}

/**
 * Record one start, step or finish. Persistence-critical: throws on database
 * failure so the route answers 5xx and the client retries with the same
 * eventKey (replays never double-count).
 */
export async function recordFleetRunEvent(
  input: FleetRunEventInput,
  now: Date = new Date()
): Promise<FleetRunWriteResult> {
  return runAtomicDbOperation(
    tx =>
      input.kind === 'start' ? start(tx, input, now) : advance(tx, input, now),
    ATOMIC
  );
}

export type FleetRunExpiry =
  | { readonly expired: false; readonly reason: string }
  | {
      readonly expired: true;
      readonly agent: string;
      readonly repair: FleetRunDeadline | null;
    };

/**
 * Deadline check for one attempt. Only the attempt the deadline was armed
 * for can expire: a retry re-arms its own deadline, and a closed run is left
 * alone. Expiry marks the run `timed_out` and opens exactly one repair run
 * (`fleet-repair`, idempotency `repair:<run>:<attempt>`). A repair run
 * that itself times out is alerted but opens no further repair.
 */
export async function expireFleetRun(
  runId: string,
  attempt: number,
  now: Date = new Date()
): Promise<FleetRunExpiry> {
  return runAtomicDbOperation(async tx => {
    const [run] = await tx
      .select()
      .from(fleetRuns)
      .where(eq(fleetRuns.id, runId))
      .for('update');
    if (!run) return { expired: false, reason: 'run_not_found' };
    if (run.attempts !== attempt)
      return { expired: false, reason: 'superseded_attempt' };
    if (isTerminalState(run.state))
      return { expired: false, reason: 'terminal' };
    if (run.deadlineAt.getTime() > now.getTime())
      return { expired: false, reason: 'deadline_moved' };
    await tx
      .update(fleetRuns)
      .set({
        state: 'timed_out',
        deadlineExceededAt: now,
        finishedAt: now,
        updatedAt: now,
      })
      .where(eq(fleetRuns.id, run.id));
    await insertEvent(tx, run.id, {
      eventKey: `deadline:${attempt}`,
      kind: 'deadline_exceeded',
      runKey: run.runKey,
      data: { attempt, deadlineAt: run.deadlineAt.toISOString() },
      occurredAt: now,
    });
    if (run.agent === FLEET_REPAIR_AGENT)
      return { expired: true, agent: run.agent, repair: null };
    const idempotencyKey = `repair:${run.id}:${attempt}`;
    const repairDeadline = new Date(now.getTime() + FLEET_REPAIR_DEADLINE_MS);
    const [repair] = await tx
      .insert(fleetRuns)
      .values({
        agent: FLEET_REPAIR_AGENT,
        runKey: idempotencyKey,
        idempotencyKey,
        triggerKind: 'deadline',
        triggerEventId: `${run.id}:${attempt}`,
        parentRunId: run.id,
        state: 'queued',
        attempts: 1,
        deadlineAt: repairDeadline,
        metadata: { failedAgent: run.agent, failedRunKey: run.runKey },
      })
      .onConflictDoNothing()
      .returning();
    if (!repair) return { expired: true, agent: run.agent, repair: null };
    await insertEvent(tx, run.id, {
      eventKey: `repair:${attempt}`,
      kind: 'repair_opened',
      runKey: run.runKey,
      data: { repairRunId: repair.id },
      occurredAt: now,
    });
    return {
      expired: true,
      agent: run.agent,
      repair: {
        runId: repair.id,
        attempt: repair.attempts,
        deadlineAt: repair.deadlineAt.toISOString(),
      },
    };
  }, ATOMIC);
}
