import { describe, expect, it } from 'vitest';
import {
  decide,
  type FunnelDay,
  funnelBar,
  type Portfolio,
  type PortfolioChannel,
} from './index';

const greenDay: FunnelDay = {
  day: 1,
  goldenPathGreen: true,
  signupToActivatedIn7d: { signups: 100, activated: 50 },
  activatedToPaidIn30d: { activated: 150, paid: 25 },
  bestFreePaybackMonths: 2.9,
  openSignupDeadManAlert: false,
  openSignupDriftAlert: false,
};
const days = Array.from({ length: 14 }, (_, index) => ({
  ...greenDay,
  day: index + 1,
}));
const green = { asOfDay: 14, days };
const baseChannel: PortfolioChannel = {
  id: 'campaign',
  kind: 'ads-retargeting',
  rung: 0,
  spendCapUsd: 2800,
  paid: 5,
  activated: 20,
  pPaybackLe6: 0.8,
  guardrailBreached: false,
  consecutiveCuts: 0,
  approval: { channelId: 'campaign', by: 'tim', maxRung: 4, at: '2026-12-05' },
};
const base: Portfolio = {
  tenant: { kind: 'company', id: 'jovie' },
  channels: [baseChannel],
  paidCustomers: 1,
  funnel: green,
};

function decision(
  channel: Partial<PortfolioChannel>,
  portfolio: Partial<Portfolio> = {}
) {
  return decide(
    { ...base, channels: [{ ...baseChannel, ...channel }], ...portfolio },
    { maxPortfolioDailyUsd: 100 }
  ).decisions[0];
}

describe('growth ladder', () => {
  it('locks both ad types at R0 before the first paid customer', () => {
    for (const kind of ['ads-retargeting', 'ads-prospecting'] as const) {
      expect(decision({ kind }, { paidCustomers: 0 })).toMatchObject({
        action: 'hold',
        rung: 0,
      });
    }
  });

  it('allows retargeting to reach R2 without funnel proof or approval and caps it there', () => {
    expect(
      decision(
        { rung: 1, approval: undefined },
        { funnel: { ...green, days: [] } }
      )
    ).toMatchObject({ action: 'raise', rung: 2 });
    expect(decision({ rung: 2 })).toMatchObject({ action: 'hold', rung: 2 });
  });

  it('requires both funnel proof and scoped approval for prospecting and higher rungs', () => {
    for (const channel of [
      { kind: 'ads-prospecting', rung: 0 },
      { kind: 'owned', rung: 2 },
    ] as const) {
      expect(
        decision(channel, { funnel: { ...green, asOfDay: 15 } })
      ).toMatchObject({ action: 'hold', needs: 'approval' });
      expect(decision({ ...channel, approval: undefined })).toMatchObject({
        action: 'hold',
        needs: 'approval',
      });
      expect(decision(channel)).toMatchObject({
        action: 'raise',
        rung: channel.rung + 1,
      });
    }
  });

  it('enforces the evidence thresholds, guardrail and spend envelope', () => {
    expect(decision({ paid: 4, activated: 19 })).toMatchObject({
      action: 'hold',
    });
    expect(decision({ rung: 1, pPaybackLe6: 0.3 })).toMatchObject({
      action: 'cut',
      rung: 0,
    });
    expect(decision({ pPaybackLe6: 0.1 })).toMatchObject({
      action: 'kill',
      rung: 0,
    });
    expect(decision({ guardrailBreached: true })).toMatchObject({
      action: 'kill',
    });
    expect(decision({ consecutiveCuts: 2 })).toMatchObject({ action: 'kill' });
    expect(decision({ spendCapUsd: 6 })).toMatchObject({
      action: 'hold',
      needs: 'approval',
    });
  });

  it('accounts for simultaneous raises and emits a stable receipt', () => {
    const portfolio = {
      ...base,
      channels: [baseChannel, { ...baseChannel, id: 'second' }],
    };
    const policy = { maxPortfolioDailyUsd: 1 };
    const result = decide(portfolio, policy);
    expect(result.decisions.map(item => item.action)).toEqual([
      'raise',
      'hold',
    ]);
    expect(result.decisions[1].needs).toBe('approval');
    expect(result.receipt).toEqual(
      decide({ ...portfolio }, { ...policy }).receipt
    );
    expect(result.receipt.inputsDigest).not.toEqual(
      decide(portfolio, { maxPortfolioDailyUsd: 2 }).receipt.inputsDigest
    );
  });
});

describe('funnelBar', () => {
  it('requires all conditions on each of the latest 14 consecutive days', () => {
    expect(funnelBar(green).passed).toBe(true);
    expect(
      funnelBar({ ...green, days: [...days.slice(1), days[1]] }).passed
    ).toBe(false);
    expect(funnelBar({ ...green, asOfDay: 15 }).passed).toBe(false);
    const failingDays: Partial<FunnelDay>[] = [
      { goldenPathGreen: false },
      { signupToActivatedIn7d: { signups: 100, activated: 30 } },
      { activatedToPaidIn30d: { activated: 50, paid: 19 } },
      { activatedToPaidIn30d: { activated: 200, paid: 20 } },
      { bestFreePaybackMonths: 3 },
      { openSignupDeadManAlert: true },
      { openSignupDriftAlert: true },
    ];
    for (const failure of failingDays) {
      expect(
        funnelBar({
          ...green,
          days: [{ ...greenDay, ...failure }, ...days.slice(1)],
        }).passed
      ).toBe(false);
    }
  });
});
