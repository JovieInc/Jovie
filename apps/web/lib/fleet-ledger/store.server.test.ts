import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { fleetRunEvents, fleetRuns } from '@/lib/db/schema/fleet-runs';
import { FLEET_LEDGER_SCHEMA, type FleetRunEventInput } from './contract';

let client: PGlite;
let database: ReturnType<typeof drizzle>;

vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (operation: (tx: unknown) => Promise<unknown>) =>
    operation(database),
}));

const { expireFleetRun, recordFleetRunEvent } = await import('./store.server');

const NOW = new Date('2026-12-18T12:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

beforeAll(async () => {
  client = new PGlite();
  await client.exec('CREATE TABLE users (id uuid PRIMARY KEY);');
  const sql = readFileSync(
    path.join(process.cwd(), 'drizzle/migrations/0201_fleet_run_ledger.sql'),
    'utf8'
  );
  await client.exec(sql.replaceAll('--> statement-breakpoint', ''));
  database = drizzle(client);
}, 60_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec('TRUNCATE fleet_run_events, fleet_runs CASCADE');
});

function start(
  overrides: Partial<FleetRunEventInput> = {}
): FleetRunEventInput {
  return {
    schema: FLEET_LEDGER_SCHEMA,
    kind: 'start',
    agent: 'lanes',
    idempotencyKey: 'tick:42',
    runKey: 'gem:1',
    eventKey: 'gem:1:start',
    occurredAt: NOW.toISOString(),
    triggerKind: 'lanes-tick',
    deadlineAt: later(10 * 60_000).toISOString(),
    metadata: {},
    ...overrides,
  } as FleetRunEventInput;
}

function step(n: number, overrides: Record<string, unknown> = {}) {
  return {
    schema: FLEET_LEDGER_SCHEMA,
    kind: 'step',
    agent: 'lanes',
    idempotencyKey: 'tick:42',
    runKey: 'gem:1',
    eventKey: `gem:1:step:${n}`,
    occurredAt: later(n * 1000).toISOString(),
    name: 'plan',
    inferenceCalls: 2,
    toolCalls: 3,
    costUsd: 0.25,
    data: {},
    ...overrides,
  } as FleetRunEventInput;
}

function finish(
  state: 'succeeded' | 'failed',
  overrides: Record<string, unknown> = {}
) {
  return {
    schema: FLEET_LEDGER_SCHEMA,
    kind: 'finish',
    agent: 'lanes',
    idempotencyKey: 'tick:42',
    runKey: 'gem:1',
    eventKey: 'gem:1:finish',
    occurredAt: later(60_000).toISOString(),
    state,
    inferenceCalls: 0,
    toolCalls: 0,
    costUsd: 0,
    data: {},
    ...overrides,
  } as FleetRunEventInput;
}

async function runRow(id: string) {
  const [row] = await database
    .select()
    .from(fleetRuns)
    .where(eq(fleetRuns.id, id));
  return row;
}

describe('fleet run ledger store (real Postgres, production migration)', () => {
  it('records start, steps and terminal state, and arms the deadline once per attempt', async () => {
    const started = await recordFleetRunEvent(start(), NOW);
    expect(started).toMatchObject({
      ok: true,
      outcome: 'created',
      state: 'running',
      attempts: 1,
    });
    if (!started.ok) throw new Error('start failed');
    expect(started.deadline).toEqual({
      runId: started.runId,
      attempt: 1,
      deadlineAt: later(10 * 60_000).toISOString(),
    });
    await recordFleetRunEvent(step(1), NOW);
    await recordFleetRunEvent(step(2), NOW);
    const done = await recordFleetRunEvent(finish('succeeded'), NOW);
    expect(done).toMatchObject({
      ok: true,
      outcome: 'applied',
      state: 'succeeded',
      deadline: null,
    });
    const row = await runRow(started.runId);
    expect(row).toMatchObject({
      state: 'succeeded',
      inferenceCalls: 4,
      toolCalls: 6,
      costUsd: '0.500000',
    });
    expect(row?.finishedAt?.toISOString()).toBe(later(60_000).toISOString());
  });

  it('replays a retried write without double-counting', async () => {
    const started = await recordFleetRunEvent(start(), NOW);
    if (!started.ok) throw new Error('start failed');
    await recordFleetRunEvent(step(1), NOW);
    expect(await recordFleetRunEvent(step(1), NOW)).toMatchObject({
      ok: true,
      outcome: 'replayed',
    });
    const replayedStart = await recordFleetRunEvent(start(), NOW);
    expect(replayedStart).toMatchObject({
      ok: true,
      outcome: 'replayed',
      attempts: 1,
    });
    if (!replayedStart.ok) throw new Error('replay failed');
    expect(replayedStart.deadline?.attempt).toBe(1);
    expect((await runRow(started.runId))?.inferenceCalls).toBe(2);
  });

  it('treats a new runKey as a retry attempt, and a duplicate after success', async () => {
    const first = await recordFleetRunEvent(start(), NOW);
    if (!first.ok) throw new Error('start failed');
    await recordFleetRunEvent(finish('failed', { error: 'boom' }), NOW);
    const retry = await recordFleetRunEvent(
      start({ runKey: 'gem:2', eventKey: 'gem:2:start' }),
      NOW
    );
    expect(retry).toMatchObject({
      ok: true,
      outcome: 'retried',
      runId: first.runId,
      attempts: 2,
      state: 'running',
    });
    expect(await recordFleetRunEvent(step(9), NOW)).toEqual({
      ok: false,
      status: 409,
      code: 'stale_attempt',
    });
    await recordFleetRunEvent(
      finish('succeeded', { runKey: 'gem:2', eventKey: 'gem:2:finish' }),
      NOW
    );
    expect(
      await recordFleetRunEvent(
        start({ runKey: 'gem:3', eventKey: 'gem:3:start' }),
        NOW
      )
    ).toMatchObject({
      ok: true,
      outcome: 'duplicate',
      state: 'succeeded',
      deadline: null,
    });
  });

  it('rejects deadlines out of bounds and steps for unknown runs', async () => {
    expect(
      await recordFleetRunEvent(
        start({ deadlineAt: later(1000).toISOString() }),
        NOW
      )
    ).toEqual({ ok: false, status: 422, code: 'deadline_too_soon' });
    expect(
      await recordFleetRunEvent(
        start({ deadlineAt: later(8 * 86_400_000).toISOString() }),
        NOW
      )
    ).toEqual({ ok: false, status: 422, code: 'deadline_too_far' });
    expect(await recordFleetRunEvent(step(1), NOW)).toEqual({
      ok: false,
      status: 404,
      code: 'run_not_found',
    });
  });

  it('a killed run times out at its deadline and opens exactly one repair run', async () => {
    const started = await recordFleetRunEvent(start(), NOW);
    if (!started.ok) throw new Error('start failed');
    await recordFleetRunEvent(step(1), NOW);
    expect(await expireFleetRun(started.runId, 1, later(5 * 60_000))).toEqual({
      expired: false,
      reason: 'deadline_moved',
    });
    const deadline = later(10 * 60_000);
    const expiry = await expireFleetRun(started.runId, 1, deadline);
    expect(expiry).toMatchObject({ expired: true, agent: 'lanes' });
    if (!expiry.expired || !expiry.repair) throw new Error('expected repair');
    expect(await runRow(started.runId)).toMatchObject({ state: 'timed_out' });
    expect(await runRow(expiry.repair.runId)).toMatchObject({
      agent: 'fleet-repair',
      state: 'queued',
      parentRunId: started.runId,
      idempotencyKey: `repair:${started.runId}:1`,
    });
    expect(await expireFleetRun(started.runId, 1, deadline)).toEqual({
      expired: false,
      reason: 'terminal',
    });
    const repairs = await database
      .select()
      .from(fleetRuns)
      .where(eq(fleetRuns.agent, 'fleet-repair'));
    expect(repairs).toHaveLength(1);
    const kinds = (
      await database
        .select()
        .from(fleetRunEvents)
        .where(eq(fleetRunEvents.runId, started.runId))
    ).map(event => event.kind);
    expect(kinds.sort()).toEqual([
      'deadline_exceeded',
      'repair_opened',
      'start',
      'step',
    ]);
  });

  it('a late real terminal report supersedes timed_out and keeps the deadline evidence', async () => {
    const started = await recordFleetRunEvent(start(), NOW);
    if (!started.ok) throw new Error('start failed');
    await expireFleetRun(started.runId, 1, later(10 * 60_000));
    expect(await recordFleetRunEvent(finish('succeeded'), NOW)).toMatchObject({
      ok: true,
      outcome: 'applied',
      state: 'succeeded',
    });
    const row = await runRow(started.runId);
    expect(row?.state).toBe('succeeded');
    expect(row?.deadlineExceededAt).not.toBeNull();
  });

  it('ignores the deadline of a superseded attempt and does not repair a repair', async () => {
    const started = await recordFleetRunEvent(start(), NOW);
    if (!started.ok) throw new Error('start failed');
    await recordFleetRunEvent(
      start({ runKey: 'gem:2', eventKey: 'gem:2:start' }),
      NOW
    );
    expect(await expireFleetRun(started.runId, 1, later(10 * 60_000))).toEqual({
      expired: false,
      reason: 'superseded_attempt',
    });
    const expiry = await expireFleetRun(started.runId, 2, later(10 * 60_000));
    if (!expiry.expired || !expiry.repair) throw new Error('expected repair');
    const repairExpiry = await expireFleetRun(
      expiry.repair.runId,
      1,
      new Date(expiry.repair.deadlineAt)
    );
    expect(repairExpiry).toEqual({
      expired: true,
      agent: 'fleet-repair',
      repair: null,
    });
  });

  it('enforces the state check constraint in the migration', async () => {
    await expect(
      client.exec(
        "INSERT INTO fleet_runs (agent, run_key, idempotency_key, trigger_kind, state, deadline_at) VALUES ('a', 'r', 'i', 't', 'zombie', now())"
      )
    ).rejects.toThrow(/fleet_runs_state_check/);
  });
});
