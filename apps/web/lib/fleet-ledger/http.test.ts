import { describe, expect, it, vi } from 'vitest';
import { FLEET_LEDGER_SCHEMA, type FleetRunEventInput } from './contract';
import {
  type FleetLedgerWriteDependencies,
  writeFleetLedgerEvent,
} from './http';

const START = {
  schema: FLEET_LEDGER_SCHEMA,
  kind: 'start',
  agent: 'pr-swarm',
  idempotencyKey: 'pr:1',
  runKey: 'gh:1:1',
  eventKey: 'gh:1:1:start',
  occurredAt: '2026-12-18T12:00:00.000Z',
  triggerKind: 'github-event',
  deadlineAt: '2026-12-18T12:30:00.000Z',
  metadata: { caller: 'spoofed', lane: 'a' },
} as FleetRunEventInput;
const DEADLINE = {
  runId: 'r1',
  attempt: 1,
  deadlineAt: '2026-12-18T12:30:00.000Z',
};
const CALLER = {
  kind: 'github' as const,
  subject: 'repo:JovieInc/Jovie:ref:refs/heads/main',
};

function deps(overrides: Partial<FleetLedgerWriteDependencies> = {}) {
  return {
    record: vi.fn(async () => ({
      ok: true as const,
      outcome: 'created' as const,
      runId: 'r1',
      state: 'running',
      attempts: 1,
      deadline: DEADLINE,
    })),
    armDeadline: vi.fn(async () => undefined),
    reportFailure: vi.fn(async () => undefined),
    ...overrides,
  } satisfies FleetLedgerWriteDependencies;
}

describe('writeFleetLedgerEvent', () => {
  it('records a start with the server-derived caller and arms its deadline', async () => {
    const d = deps();
    const response = await writeFleetLedgerEvent(START, CALLER, d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      outcome: 'created',
      runId: 'r1',
      state: 'running',
      attempts: 1,
    });
    expect(d.record).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: {
          lane: 'a',
          caller: 'github:repo:JovieInc/Jovie:ref:refs/heads/main',
        },
      })
    );
    expect(d.armDeadline).toHaveBeenCalledWith(DEADLINE);
  });

  it('fails closed with 503 when the write or the deadline arm fails', async () => {
    const writeFails = deps({
      record: vi.fn(async () => {
        throw new Error('db down');
      }),
    });
    const a = await writeFleetLedgerEvent(START, CALLER, writeFails);
    expect(a.status).toBe(503);
    expect(writeFails.reportFailure).toHaveBeenCalled();
    const armFails = deps({
      armDeadline: vi.fn(async () => {
        throw new Error('queue down');
      }),
    });
    const b = await writeFleetLedgerEvent(START, { kind: 'token' }, armFails);
    expect(b.status).toBe(503);
    expect(await b.json()).toMatchObject({
      code: 'deadline_unarmed',
      retryable: true,
    });
  });

  it('passes store rejections through with their status', async () => {
    const d = deps({
      record: vi.fn(async () => ({
        ok: false as const,
        status: 409 as const,
        code: 'stale_attempt',
      })),
    });
    const response = await writeFleetLedgerEvent(START, { kind: 'summer' }, d);
    expect(response.status).toBe(409);
    expect(d.armDeadline).not.toHaveBeenCalled();
  });
});
