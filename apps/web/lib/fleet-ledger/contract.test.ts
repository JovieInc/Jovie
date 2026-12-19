import { describe, expect, it } from 'vitest';
import {
  deadlineError,
  decideEvent,
  decideStart,
  FLEET_LEDGER_SCHEMA,
  fleetRunEventSchema,
} from './contract';

const now = new Date('2026-12-18T12:00:00Z');

describe('fleet ledger contract', () => {
  it('decides starts by trigger identity', () => {
    expect(decideStart(null, 'a')).toEqual({ action: 'create' });
    expect(decideStart({ runKey: 'a', state: 'running' }, 'a')).toEqual({
      action: 'replay',
    });
    expect(decideStart({ runKey: 'a', state: 'succeeded' }, 'b')).toEqual({
      action: 'duplicate',
    });
    expect(decideStart({ runKey: 'a', state: 'timed_out' }, 'b')).toEqual({
      action: 'retry',
    });
  });

  it('keeps terminal states final except timed_out', () => {
    expect(
      decideEvent(
        { runKey: 'a', state: 'running' },
        { kind: 'step', runKey: 'b' }
      )
    ).toEqual({ action: 'reject', code: 'stale_attempt' });
    expect(
      decideEvent(
        { runKey: 'a', state: 'failed' },
        { kind: 'step', runKey: 'a' }
      )
    ).toEqual({ action: 'record_only' });
    expect(
      decideEvent(
        { runKey: 'a', state: 'failed' },
        { kind: 'finish', runKey: 'a', state: 'succeeded' }
      )
    ).toEqual({ action: 'record_only' });
    expect(
      decideEvent(
        { runKey: 'a', state: 'timed_out' },
        { kind: 'finish', runKey: 'a', state: 'failed' }
      )
    ).toEqual({ action: 'apply', state: 'failed' });
  });

  it('bounds deadlines', () => {
    expect(deadlineError(new Date(now.getTime() + 60_000), now)).toBeNull();
    expect(deadlineError(new Date(now.getTime() + 1_000), now)).toBe(
      'deadline_too_soon'
    );
    expect(deadlineError(new Date(now.getTime() + 8 * 86_400_000), now)).toBe(
      'deadline_too_far'
    );
  });

  it('refuses a caller-reported timed_out and oversized data', () => {
    const finish = {
      schema: FLEET_LEDGER_SCHEMA,
      kind: 'finish',
      agent: 'a',
      idempotencyKey: 'i',
      runKey: 'r',
      eventKey: 'e',
      occurredAt: now.toISOString(),
    };
    expect(
      fleetRunEventSchema.safeParse({ ...finish, state: 'timed_out' }).success
    ).toBe(false);
    expect(
      fleetRunEventSchema.safeParse({
        ...finish,
        state: 'failed',
        data: { blob: 'x'.repeat(9000) },
      }).success
    ).toBe(false);
    expect(
      fleetRunEventSchema.safeParse({ ...finish, state: 'failed' }).success
    ).toBe(true);
  });
});
