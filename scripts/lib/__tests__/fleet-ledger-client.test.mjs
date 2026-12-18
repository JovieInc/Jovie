import { describe, expect, it, vi } from 'vitest';
import {
  createFleetLedgerTransport,
  FleetLedgerError,
  resolveFleetLedgerToken,
  startFleetRun,
  withFleetRun,
} from '../fleet-ledger-client.mjs';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function recorder(responses = {}) {
  const events = [];
  const send = vi.fn(async event => {
    events.push(event);
    return (
      responses[event.kind] ?? {
        ok: true,
        outcome: 'created',
        runId: 'r1',
        attempts: 1,
      }
    );
  });
  return { events, send };
}

describe('fleet ledger client', () => {
  it('writes start, numbered steps and finish with stable event keys', async () => {
    const { events, send } = recorder();
    const run = await startFleetRun({
      agent: 'lanes',
      idempotencyKey: 'tick:1',
      runKey: 'gem:1',
      triggerKind: 'lanes-tick',
      deadlineMs: 600_000,
      send,
      now: () => NOW,
    });
    await run.step('plan', { inferenceCalls: 1, toolCalls: 2 });
    await run.step('act');
    await run.finish('succeeded', { costUsd: 0.1 });
    expect(events.map(e => e.eventKey)).toEqual([
      'gem:1:start',
      'gem:1:step:1',
      'gem:1:step:2',
      'gem:1:finish',
    ]);
    expect(events[0]).toMatchObject({
      schema: 'jovie.fleet-run/v1',
      deadlineAt: '2026-12-18T12:10:00.000Z',
    });
    expect(events[1]).toMatchObject({
      inferenceCalls: 1,
      toolCalls: 2,
      costUsd: 0,
    });
    expect(events[3]).toMatchObject({ state: 'succeeded', costUsd: 0.1 });
  });

  it('requires a deadline', async () => {
    await expect(
      startFleetRun({
        agent: 'a',
        idempotencyKey: 'i',
        runKey: 'r',
        triggerKind: 't',
        send: vi.fn(),
      })
    ).rejects.toThrow(FleetLedgerError);
  });

  it('withFleetRun records a failure and rethrows, and skips duplicates', async () => {
    const { events, send } = recorder();
    const options = {
      agent: 'a',
      idempotencyKey: 'i',
      runKey: 'r',
      triggerKind: 't',
      deadlineMs: 60_000,
      send,
      now: () => NOW,
    };
    await expect(
      withFleetRun(options, async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(events.at(-1)).toMatchObject({
      kind: 'finish',
      state: 'failed',
      error: 'boom',
    });
    const dup = recorder({
      start: { ok: true, outcome: 'duplicate', runId: 'r1' },
    });
    const work = vi.fn();
    expect(
      await withFleetRun({ ...options, send: dup.send }, work)
    ).toMatchObject({ skipped: true });
    expect(work).not.toHaveBeenCalled();
  });

  it('retries transient failures with the same body, and stops on a client error', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { code: 'ledger_unavailable' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    const send = createFleetLedgerTransport({
      baseUrl: 'https://jov.test',
      token: 't',
      fetchImpl,
      backoffMs: 0,
    });
    expect(await send({ kind: 'step', eventKey: 'k' })).toEqual({ ok: true });
    expect(fetchImpl.mock.calls[0][1].body).toBe(
      fetchImpl.mock.calls[1][1].body
    );
    expect(String(fetchImpl.mock.calls[0][0])).toBe(
      'https://jov.test/api/internal/ovie/fleet/runs'
    );
    const reject = vi
      .fn()
      .mockResolvedValue(jsonResponse(409, { code: 'stale_attempt' }));
    const strict = createFleetLedgerTransport({
      baseUrl: 'https://jov.test',
      token: 't',
      fetchImpl: reject,
      backoffMs: 0,
    });
    await expect(strict({ kind: 'finish' })).rejects.toMatchObject({
      status: 409,
      code: 'stale_attempt',
    });
    expect(reject).toHaveBeenCalledTimes(1);
  });

  it('resolves the shared token first, then GitHub OIDC for the ledger audience', async () => {
    expect(
      await resolveFleetLedgerToken({ env: { FLEET_LEDGER_TOKEN: 'shared' } })
    ).toBe('shared');
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { value: 'oidc-jwt' }));
    const token = await resolveFleetLedgerToken({
      env: {
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://gh.test/token?x=1',
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b',
      },
      fetchImpl,
    });
    expect(token).toBe('oidc-jwt');
    expect(String(fetchImpl.mock.calls[0][0])).toContain(
      'audience=jovie-fleet-ledger'
    );
    await expect(resolveFleetLedgerToken({ env: {} })).rejects.toThrow(
      /No fleet ledger credential/
    );
  });
});
