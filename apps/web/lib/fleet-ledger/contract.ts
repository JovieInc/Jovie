import { z } from 'zod';

/**
 * Fleet run ledger contract (JOV-17527). Pure: shared by the ingest route,
 * the store, the deadline workflow and tests. The scripts clients
 * (scripts/lib/fleet-ledger-client.mjs, scripts/lib/fleet_run_ledger.py) send
 * exactly these shapes.
 */
export const FLEET_LEDGER_SCHEMA = 'jovie.fleet-run/v1';

export const FLEET_RUN_STATES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
] as const;
export type FleetRunState = (typeof FLEET_RUN_STATES)[number];

export const FLEET_RUN_TERMINAL_STATES = [
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
] as const satisfies readonly FleetRunState[];
export type FleetRunTerminalState = (typeof FLEET_RUN_TERMINAL_STATES)[number];

/** States a caller may report in a finish event; `timed_out` is the ledger's. */
export const FLEET_RUN_REPORTED_TERMINAL_STATES = [
  'succeeded',
  'failed',
  'cancelled',
] as const satisfies readonly FleetRunTerminalState[];

export const FLEET_RUN_EVENT_KINDS = [
  'start',
  'step',
  'finish',
  'deadline_exceeded',
  'repair_opened',
] as const;
export type FleetRunEventKind = (typeof FLEET_RUN_EVENT_KINDS)[number];

/**
 * Abuse limits for the ledger (security rule "No Unlimited Anything").
 * - body: one ingest request body, bytes (enforced by the route pipeline).
 * The ingest route shares the fleet ingress rate limit (limitFleetRequest).
 * - deadline: how far ahead a start may put `deadlineAt`; longer work
 *   reports a step and is split into child runs.
 * - eventsPerRun: events accepted for one run; past it, writes get 429 and
 *   the run still closes (finish is always accepted).
 * - data: serialized `data`/`metadata` bytes per event.
 */
export const FLEET_LEDGER_LIMITS = Object.freeze({
  maxBodyBytes: 32 * 1024,
  maxDeadlineMs: 7 * 24 * 60 * 60 * 1000,
  minDeadlineMs: 30 * 1000,
  maxEventsPerRun: 2_000,
  maxDataBytes: 8 * 1024,
  maxCallsPerStep: 10_000,
});

/** Repair runs get this long to be picked up before they alert themselves. */
export const FLEET_REPAIR_DEADLINE_MS = 24 * 60 * 60 * 1000;
export const FLEET_REPAIR_AGENT = 'fleet-repair';

const key = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@#+-]*$/u, 'unsupported characters');
const agent = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/u, 'agent must be a lowercase slug');
const isoDate = z.iso.datetime({ offset: true });
const boundedRecord = z
  .record(z.string().max(80), z.unknown())
  .refine(
    value => JSON.stringify(value).length <= FLEET_LEDGER_LIMITS.maxDataBytes,
    'data too large'
  );
const calls = z
  .number()
  .int()
  .min(0)
  .max(FLEET_LEDGER_LIMITS.maxCallsPerStep)
  .default(0);
const cost = z.number().min(0).max(10_000).default(0);

const base = {
  schema: z.literal(FLEET_LEDGER_SCHEMA),
  agent,
  idempotencyKey: key,
  runKey: key,
  eventKey: key,
  occurredAt: isoDate,
};

export const fleetRunStartSchema = z
  .object({
    ...base,
    kind: z.literal('start'),
    triggerKind: z.string().trim().min(1).max(40),
    triggerEventId: key.optional(),
    deadlineAt: isoDate,
    parentRunId: z.uuid().optional(),
    model: z.string().trim().min(1).max(120).optional(),
    metadata: boundedRecord.default({}),
  })
  .strict();

export const fleetRunStepSchema = z
  .object({
    ...base,
    kind: z.literal('step'),
    name: z.string().trim().min(1).max(120),
    inferenceCalls: calls,
    toolCalls: calls,
    costUsd: cost,
    data: boundedRecord.default({}),
  })
  .strict();

export const fleetRunFinishSchema = z
  .object({
    ...base,
    kind: z.literal('finish'),
    state: z.enum(FLEET_RUN_REPORTED_TERMINAL_STATES),
    inferenceCalls: calls,
    toolCalls: calls,
    costUsd: cost,
    error: z.string().trim().min(1).max(2_000).optional(),
    data: boundedRecord.default({}),
  })
  .strict();

export const fleetRunEventSchema = z.discriminatedUnion('kind', [
  fleetRunStartSchema,
  fleetRunStepSchema,
  fleetRunFinishSchema,
]);
export type FleetRunEventInput = z.infer<typeof fleetRunEventSchema>;
export type FleetRunStartInput = z.infer<typeof fleetRunStartSchema>;

export function isTerminalState(state: string): state is FleetRunTerminalState {
  return (FLEET_RUN_TERMINAL_STATES as readonly string[]).includes(state);
}

/**
 * Deadline bounds relative to the server clock, so a caller cannot park a
 * run forever or schedule an alert in the past.
 */
export function deadlineError(deadlineAt: Date, now: Date): string | null {
  const ahead = deadlineAt.getTime() - now.getTime();
  if (Number.isNaN(ahead)) return 'deadline_invalid';
  if (ahead < FLEET_LEDGER_LIMITS.minDeadlineMs) return 'deadline_too_soon';
  if (ahead > FLEET_LEDGER_LIMITS.maxDeadlineMs) return 'deadline_too_far';
  return null;
}

export type StartDecision =
  | { readonly action: 'create' }
  | { readonly action: 'replay' }
  | { readonly action: 'retry' }
  | { readonly action: 'duplicate' };

/**
 * What a start does to an existing run with the same trigger identity.
 * The same runKey is a retried request (replay). A new runKey after a
 * success is a duplicate trigger the caller should skip; after any other
 * state it is a new attempt of the same run.
 */
export function decideStart(
  existing: { readonly runKey: string; readonly state: string } | null,
  runKey: string
): StartDecision {
  if (!existing) return { action: 'create' };
  if (existing.runKey === runKey) return { action: 'replay' };
  if (existing.state === 'succeeded') return { action: 'duplicate' };
  return { action: 'retry' };
}

export type CloseDecision =
  | { readonly action: 'apply'; readonly state: FleetRunState }
  | { readonly action: 'record_only' }
  | { readonly action: 'reject'; readonly code: 'stale_attempt' };

/**
 * Steps and finishes must come from the current attempt. A step on a closed
 * run is kept as evidence but cannot reopen it. A real terminal report
 * supersedes `timed_out` (the ledger keeps `deadlineExceededAt`); any other
 * terminal state is final.
 */
export function decideEvent(
  run: { readonly runKey: string; readonly state: string },
  event:
    | { readonly kind: 'step'; readonly runKey: string }
    | {
        readonly kind: 'finish';
        readonly runKey: string;
        readonly state: FleetRunTerminalState;
      }
): CloseDecision {
  if (run.runKey !== event.runKey)
    return { action: 'reject', code: 'stale_attempt' };
  if (event.kind === 'step') {
    return isTerminalState(run.state)
      ? { action: 'record_only' }
      : { action: 'apply', state: 'running' };
  }
  if (!isTerminalState(run.state) || run.state === 'timed_out')
    return { action: 'apply', state: event.state };
  return { action: 'record_only' };
}
