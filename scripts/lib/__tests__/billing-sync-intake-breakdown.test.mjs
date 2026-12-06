// ci-lane: script-contract-vitest group=billing-sync-intake-breakdown
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  runBillingSyncIntake,
  summarizeWebhookBacklogForLog,
} from '../../billing-sync-intake.mjs';

const BREAKDOWN = {
  total: 1332,
  livemode: { live: 2, test: 1320, unknown: 10 },
  oldestCreatedAt: '2026-09-01T00:00:00.000Z',
  newestCreatedAt: '2026-11-27T00:00:00.000Z',
  typeCount: 3,
  omittedTypeCount: 0,
  omittedCount: 0,
  types: [
    {
      type: 'customer.subscription.created',
      count: 700,
      live: 0,
      test: 700,
      unknown: 0,
      customer: 'cus_should_not_print',
    },
    { type: 'invoice.payment_succeeded', count: 620, test: 620 },
    { type: 'Bad Type <x>', count: 12, live: 2, unknown: 10 },
  ],
};

describe('summarizeWebhookBacklogForLog', () => {
  it('keeps type names and counts only', () => {
    const line = summarizeWebhookBacklogForLog({
      unprocessedWebhookBreakdown: BREAKDOWN,
    });
    expect(line).toEqual({
      unprocessedWebhookBreakdown: {
        total: 1332,
        livemode: { live: 2, test: 1320, unknown: 10 },
        typeCount: 3,
        omittedTypeCount: 0,
        omittedCount: 0,
        types: [
          {
            type: 'customer.subscription.created',
            count: 700,
            live: 0,
            test: 700,
            unknown: 0,
          },
          {
            type: 'invoice.payment_succeeded',
            count: 620,
            live: 0,
            test: 620,
            unknown: 0,
          },
          { type: 'unrecognized', count: 12, live: 2, test: 0, unknown: 10 },
        ],
      },
    });
    const text = JSON.stringify(line);
    expect(text).not.toContain('cus_');
    expect(text).not.toContain('CreatedAt');
  });

  it('caps the printed types at 20 and zeroes non-numeric counts', () => {
    const types = Array.from({ length: 30 }, (_, i) => ({
      type: `event.t${i}`,
      count: 'many',
    }));
    const line = summarizeWebhookBacklogForLog({
      unprocessedWebhookBreakdown: { total: -4, types },
    });
    expect(line.unprocessedWebhookBreakdown.types).toHaveLength(20);
    expect(line.unprocessedWebhookBreakdown.types[0].count).toBe(0);
    expect(line.unprocessedWebhookBreakdown.total).toBe(0);
  });

  it('says whether the breakdown was missing or its read failed', () => {
    expect(summarizeWebhookBacklogForLog({})).toEqual({
      unprocessedWebhookBreakdown: null,
      reason: 'missing',
    });
    expect(
      summarizeWebhookBacklogForLog({ unprocessedWebhookBreakdown: null })
    ).toEqual({ unprocessedWebhookBreakdown: null, reason: 'read_failed' });
  });
});

const NOW = Date.parse('2026-11-28T00:00:00.000Z');

function healthEnv() {
  return {
    BILLING_HEALTH_JSON: JSON.stringify({
      metrics: {
        lastReconciliationAt: new Date(NOW - 60 * 60 * 1000).toISOString(),
        lastReconciliationSuccess: true,
        unprocessedWebhookCount: 1332,
      },
      unprocessedWebhookBreakdown: BREAKDOWN,
    }),
  };
}

describe('runBillingSyncIntake breakdown log', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('prints the counts-only breakdown in the job log', async () => {
    vi.stubEnv('REMEDIATION_TRIGGERS_DISABLED', 'true');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const log = vi.fn();

    const result = await runBillingSyncIntake({ env: healthEnv(), log });

    expect(result.ok).toBe(true);
    expect(log).toHaveBeenCalledOnce();
    const printed = JSON.parse(log.mock.calls[0][0]);
    expect(printed.unprocessedWebhookBreakdown.total).toBe(1332);
    expect(printed.unprocessedWebhookBreakdown.livemode.test).toBe(1320);
  });

  it('prints the breakdown before a failing Linear step', async () => {
    vi.stubEnv('REMEDIATION_TRIGGERS_DISABLED', 'false');
    vi.stubEnv('LINEAR_API_KEY', '');
    const log = vi.fn();
    const fetchImpl = vi.fn();

    await expect(
      runBillingSyncIntake({ env: healthEnv(), log, fetchImpl })
    ).rejects.toThrow('Billing sync intake failed');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledOnce();
  });
});
