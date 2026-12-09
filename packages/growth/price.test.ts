import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAN_PRICES } from '../../apps/web/lib/config/plan-prices';
import {
  type ChannelSpec,
  type LedgerSlice,
  marginalCac,
  price,
} from './index';

const footer = readFileSync(
  new URL('../../canon/growth-loops.jsonl', import.meta.url),
  'utf8'
)
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line) as ChannelSpec)
  .find(channel => channel.id === 'via-jovie-footer');

if (!footer) throw new Error('Missing via-jovie-footer registry entry');

const ledger: LedgerSlice = {
  tenant: { kind: 'company', id: 'jovie' },
  channel: { ...footer, kind: 'referral', cashSpend: 0, rung: 0 },
  activated: 80,
  paid: 12,
  nonCashCostUsd: 600,
  planPriceUsd: PLAN_PRICES.pro.monthly,
  stripeFeePerPaidMonthUsd: 0.65,
  platformPaid: 18,
  seed: 16732,
};

describe('price', () => {
  it('replays the via-jovie-footer posterior from the same seed', () => {
    const result = price(ledger);
    expect(result.paybackMonths).toEqual(price(ledger).paybackMonths);
    expect(result.paybackMonths).not.toEqual(
      price({ ...ledger, seed: 1 }).paybackMonths
    );
    expect(result.paybackMonths).toHaveLength(2048);
    expect(result.pPaybackLe(6)).toBeGreaterThan(0);
    expect(result.pPaybackLe(6)).toBeLessThan(1);
    expect(result.pPaybackLe(3)).toBeLessThan(result.pPaybackLe(6));
    expect(result.incrementalPaid).toBeCloseTo(9.6);
    expect(result.loadedCac).toBeCloseTo(62.5);
    expect(result.cashCac).toBe(0);
    expect(result.contributionPerPaidMonth).toBeCloseTo(
      PLAN_PRICES.pro.monthly - 2.45
    );
    expect(result.platformDriftRatio).toBe(1.5);
    expect(result.costPerActivation).toBe(7.5);
    expect(result.monthlyCosts.aiCompute).toEqual({ usd: 1.5, assumed: true });
    expect(result.monthlyCosts.infra).toEqual({ usd: 0.3, assumed: true });
  });

  it('preserves no-payback mass and honors measured zero costs and incrementality', () => {
    const result = price({
      ...ledger,
      goDarkIncrementality: 0,
      aiComputePerPaidMonthUsd: 0,
      infraPerPaidMonthUsd: 0,
    });
    expect(result.loadedCac).toBeNull();
    expect(result.paybackMonths.every(draw => draw === null)).toBe(true);
    expect(result.pPaybackLe(100)).toBe(0);
    expect(result.monthlyCosts.aiCompute).toEqual({ usd: 0, assumed: false });
    expect(result.monthlyCosts.infra).toEqual({ usd: 0, assumed: false });
    expect(result.incrementality).toEqual({ factor: 0, assumed: false });
  });

  it('requires a positive increase in incremental paid for marginal CAC', () => {
    expect(marginalCac(ledger, ledger)).toBeNull();
    const expanded = { ...ledger, paid: 17, nonCashCostUsd: 728 };
    expect(marginalCac(ledger, expanded)).toBeCloseTo(40);
  });
});
