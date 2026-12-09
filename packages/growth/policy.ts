import { createHash } from 'node:crypto';
import { type FunnelState, funnelBar } from './funnel';
import type { ChannelKind, Rung, Tenant } from './types';

export const LADDER = {
  0: { dailyUsd: 0, days: 0 },
  1: { dailyUsd: 1, days: 7 },
  2: { dailyUsd: 5, days: 14 },
  3: { dailyUsd: 25, days: 21 },
  4: { dailyUsd: 100, days: 28 },
} as const;

const POLICY_VERSION = 'growth-ladder/v1';

export interface RungApproval {
  channelId: string;
  maxRung: Rung;
  by: 'tim';
  at: string;
}

export interface PortfolioChannel {
  id: string;
  kind: ChannelKind;
  rung: Rung;
  /** Max total USD for this channel's next rung. */
  spendCapUsd: number;
  paid: number;
  activated: number;
  /** Supply price(slice).pPaybackLe(6) for the mature cohort. */
  pPaybackLe6: number;
  guardrailBreached: boolean;
  consecutiveCuts: number;
  approval?: RungApproval;
}

export interface Portfolio {
  tenant: Tenant;
  /** Channels are evaluated in priority order for the shared spend envelope. */
  channels: readonly PortfolioChannel[];
  /** Lifetime paid customers for this tenant, across channels. */
  paidCustomers: number;
  funnel: FunnelState;
}

export interface Policy {
  maxPortfolioDailyUsd: number;
}

interface Decision {
  channelId: string;
  action: 'raise' | 'hold' | 'cut' | 'kill';
  rung: Rung;
  reason: string;
  needs?: 'approval';
}

function change(
  channel: PortfolioChannel,
  action: Decision['action'],
  rung: Rung,
  reason: string
): Decision {
  return { channelId: channel.id, action, rung, reason };
}

function approvalCovers(channel: PortfolioChannel, rung: Rung) {
  const approval = channel.approval;
  return (
    approval?.channelId === channel.id &&
    approval.by === 'tim' &&
    Number.isFinite(Date.parse(approval.at)) &&
    approval.maxRung >= rung
  );
}

function allowedRung(
  channel: PortfolioChannel,
  rung: Rung,
  paidCustomers: number,
  funnelPassed: boolean
) {
  if (rung === 0) return true;
  const isAd =
    channel.kind === 'ads-retargeting' || channel.kind === 'ads-prospecting';
  if (isAd && !(paidCustomers >= 1)) return false;
  if (channel.kind === 'ads-retargeting' && rung > 2) return false;
  if (channel.kind === 'ads-prospecting' || rung > 2) {
    return funnelPassed && approvalCovers(channel, rung);
  }
  return true;
}

function recommend(
  channel: PortfolioChannel,
  paidCustomers: number,
  funnelPassed: boolean
): Decision {
  const { pPaybackLe6, rung } = channel;
  if (channel.guardrailBreached)
    return change(channel, 'kill', 0, 'guardrail-breach');
  if (channel.consecutiveCuts >= 2)
    return change(channel, 'kill', 0, 'two-consecutive-cuts');
  if (pPaybackLe6 <= 0.1) return change(channel, 'kill', 0, 'unlikely-payback');

  let allowed = rung;
  while (!allowedRung(channel, allowed, paidCustomers, funnelPassed)) {
    allowed = (allowed - 1) as Rung;
  }
  if (allowed !== rung) return change(channel, 'cut', allowed, 'rung-locked');

  if (pPaybackLe6 <= 0.3 && rung > 0) {
    return change(
      channel,
      'cut',
      (rung - 1) as Rung,
      'low-payback-probability'
    );
  }
  if (
    !(pPaybackLe6 >= 0.8 && (channel.paid >= 5 || channel.activated >= 20)) ||
    rung === 4
  ) {
    return change(channel, 'hold', rung, 'raise-criteria-unmet');
  }

  const next = (rung + 1) as Rung;
  if (!allowedRung(channel, next, paidCustomers, funnelPassed)) {
    const hold = change(channel, 'hold', rung, 'rung-locked');
    return (paidCustomers < 1 && channel.kind.startsWith('ads-')) ||
      (channel.kind === 'ads-retargeting' && next > 2)
      ? hold
      : { ...hold, needs: 'approval' };
  }

  return change(channel, 'raise', next, 'raise-criteria-met');
}

/** Stable over object key insertion order. Array order remains significant. */
function inputsDigest(portfolio: Portfolio, policy: Policy) {
  const canonical = JSON.stringify(
    { portfolio, policy },
    (_key, value: unknown) => {
      if (typeof value !== 'object' || value === null || Array.isArray(value))
        return value;
      const record = value as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map(key => [key, record[key]])
      );
    }
  );
  return createHash('sha256').update(canonical).digest('hex');
}

export function decide(portfolio: Portfolio, policy: Policy) {
  const funnel = funnelBar(portfolio.funnel);
  const proposals = portfolio.channels.map(channel => ({
    channel,
    decision: recommend(channel, portfolio.paidCustomers, funnel.passed),
  }));

  // Account for cuts before evaluating competing raises against the envelope.
  let dailyUsd = proposals.reduce((total, { channel, decision }) => {
    const rung = decision.action === 'raise' ? channel.rung : decision.rung;
    return total + LADDER[rung].dailyUsd;
  }, 0);

  const decisions = proposals.map(({ channel, decision }): Decision => {
    if (decision.action !== 'raise') return decision;

    const next = LADDER[decision.rung];
    const increase = next.dailyUsd - LADDER[channel.rung].dailyUsd;
    if (
      !(
        next.dailyUsd * next.days <= channel.spendCapUsd &&
        dailyUsd + increase <= policy.maxPortfolioDailyUsd
      )
    ) {
      return {
        ...change(channel, 'hold', channel.rung, 'outside-spend-envelope'),
        needs: 'approval',
      };
    }

    dailyUsd += increase;
    return decision;
  });

  return {
    decisions,
    receipt: {
      inputsDigest: inputsDigest(portfolio, policy),
      policyVersion: POLICY_VERSION,
    },
  };
}
