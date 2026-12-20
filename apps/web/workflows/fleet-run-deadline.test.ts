import { describe, expect, it, vi } from 'vitest';

const sleep = vi.fn(async (_until: Date) => undefined);
const expireFleetRun = vi.fn();
const captureError = vi.fn(async () => undefined);
vi.mock('workflow', () => ({ sleep }));
vi.mock('@/lib/fleet-ledger/store.server', () => ({ expireFleetRun }));
vi.mock('@/lib/error-tracking', () => ({ captureError }));

const { fleetRunDeadlineWorkflow } = await import('./fleet-run-deadline');

const DEADLINE = {
  runId: 'r1',
  attempt: 1,
  deadlineAt: '2026-12-18T12:10:00.000Z',
};
const REPAIR = {
  runId: 'rep',
  attempt: 1,
  deadlineAt: '2026-12-19T12:10:00.000Z',
};

describe('fleetRunDeadlineWorkflow', () => {
  it('sleeps to the deadline, alerts on expiry, then watches the repair run', async () => {
    expireFleetRun
      .mockResolvedValueOnce({ expired: true, agent: 'lanes', repair: REPAIR })
      .mockResolvedValueOnce({
        expired: true,
        agent: 'fleet-repair',
        repair: null,
      });
    const result = await fleetRunDeadlineWorkflow(DEADLINE);
    expect(sleep.mock.calls.map(([d]) => d.toISOString())).toEqual([
      DEADLINE.deadlineAt,
      REPAIR.deadlineAt,
    ]);
    expect(expireFleetRun).toHaveBeenNthCalledWith(1, 'r1', 1);
    expect(expireFleetRun).toHaveBeenNthCalledWith(2, 'rep', 1);
    expect(captureError).toHaveBeenCalledTimes(2);
    expect(result.checked).toBe(2);
  });

  it('stays quiet when the run closed in time', async () => {
    sleep.mockClear();
    captureError.mockClear();
    expireFleetRun
      .mockReset()
      .mockResolvedValueOnce({ expired: false, reason: 'terminal' });
    const result = await fleetRunDeadlineWorkflow(DEADLINE);
    expect(result).toEqual({
      checked: 1,
      lastExpiry: { expired: false, reason: 'terminal' },
    });
    expect(captureError).not.toHaveBeenCalled();
  });
});
