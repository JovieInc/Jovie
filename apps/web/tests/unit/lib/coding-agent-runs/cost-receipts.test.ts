import { describe, expect, it } from 'vitest';
import { codingAgentRunToReceiptEntry } from '@/lib/coding-agent-runs/cost-per-landed-pr';
import {
  classifySpendAmount,
  summarizeCostPerVerifiedOutcome,
} from '@/lib/coding-agent-runs/cost-receipts';

describe('classifySpendAmount', () => {
  it('never classifies missing usage as measured zero', () => {
    expect(
      classifySpendAmount({
        costSource: 'actual',
        costUsd: 0,
        usageObserved: false,
      })
    ).toMatchObject({ status: 'unknown', usd: null });
  });

  it('allows explicit verified zero when usage was observed', () => {
    expect(
      classifySpendAmount({
        costSource: 'actual',
        costUsd: 0,
        usageObserved: true,
        explicitZeroReason: 'included_quota',
      })
    ).toMatchObject({ status: 'measured', usd: 0, explicitZero: true });
  });
});

describe('summarizeCostPerVerifiedOutcome', () => {
  it('includes retries and failures in measured spend but keeps unknown separate', () => {
    const summary = summarizeCostPerVerifiedOutcome([
      {
        id: 'landed-1',
        outcomeLabel: 'landed',
        costSource: 'actual',
        costUsd: 4,
        prUrl: 'https://github.com/JovieInc/Jovie/pull/1',
      },
      {
        id: 'retry-1',
        outcomeLabel: 'failed',
        costSource: 'actual',
        costUsd: 2,
        attemptNumber: 2,
        prUrl: 'https://github.com/JovieInc/Jovie/pull/1',
      },
      {
        id: 'unknown-1',
        outcomeLabel: 'landed',
        costSource: 'actual',
        costUsd: 9,
        usageObserved: false,
        prUrl: 'https://github.com/JovieInc/Jovie/pull/2',
      },
    ]);

    expect(summary.measuredTotalUsd).toBe(6);
    expect(summary.verifiedOutcomeCount).toBe(2);
    expect(summary.completeCostPerVerifiedOutcomeUsd).toBeNull();
    expect(summary.isLowerBoundOnly).toBe(true);
    expect(summary.scoreboard).toMatchObject({
      status: 'measurement_gap',
      reprioritizeTeam: false,
    });
  });

  it('emits trustworthy red when complete spend exceeds target', () => {
    const summary = summarizeCostPerVerifiedOutcome(
      [
        {
          outcomeLabel: 'landed',
          costSource: 'actual',
          costUsd: 20,
          prUrl: 'https://github.com/JovieInc/Jovie/pull/9',
        },
      ],
      { targetMaxUsdPerOutcome: 10 }
    );
    expect(summary.completeCostPerVerifiedOutcomeUsd).toBe(20);
    expect(summary.scoreboard).toMatchObject({
      status: 'red',
      reprioritizeTeam: true,
    });
  });
});

describe('codingAgentRunToReceiptEntry', () => {
  it('maps DB rows into receipt entries without coercing usage', () => {
    const entry = codingAgentRunToReceiptEntry({
      id: 'row-1',
      outcomeLabel: 'landed',
      costSource: 'actual',
      costUsd: 3.5,
      prUrl: 'https://github.com/JovieInc/Jovie/pull/4',
    });
    expect(entry.verifiedOutcomeId).toBe(
      'https://github.com/JovieInc/Jovie/pull/4'
    );
    expect(entry.usageObserved).toBeUndefined();
  });
});
