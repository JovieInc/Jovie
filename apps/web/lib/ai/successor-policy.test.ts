import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateSuccessor,
  SUCCESSOR_POLICY,
} from '../../../../ops/models/successor-policy';

const currentPricing = {
  inputUsdPerMillion: 0.2,
  outputUsdPerMillion: 1.5,
};
const usage = { inputTokens: 20_000, outputTokens: 1_000 };
const proposal = {
  currentModelFamily: 'zai:glm-flash',
  currentModelId: 'current-model',
  currentPricing,
  usage,
  pricingCheck: 'passed' as const,
  successor: {
    modelId: '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    pricing: { inputUsdPerMillion: 0.21, outputUsdPerMillion: 1.575 },
  },
};

describe('evaluateSuccessor', () => {
  it('refuses and flags when the pricing check fails', () => {
    expect(
      evaluateSuccessor({ ...proposal, pricingCheck: 'failed' })
    ).toMatchObject({
      action: 'refuse-and-flag',
      reason: 'pricing-check-failed',
      flagTo: 'Tim',
    });
  });

  it('fails closed when pricing data is missing', () => {
    expect(
      evaluateSuccessor({
        ...proposal,
        successor: { ...proposal.successor, pricing: null },
      })
    ).toMatchObject({
      action: 'refuse-and-flag',
      reason: 'pricing-unavailable',
      flagTo: 'Tim',
    });
  });

  it('refuses and includes the blended delta when it exceeds 5%', () => {
    const result = evaluateSuccessor({
      ...proposal,
      successor: {
        ...proposal.successor,
        pricing: { inputUsdPerMillion: 0.3, outputUsdPerMillion: 1.8 },
      },
    });
    expect(result).toMatchObject({
      action: 'refuse-and-flag',
      reason: 'above-spend-limit',
      flagTo: 'Tim',
    });
    if (result.action === 'refuse-and-flag') {
      expect(result.deltaPercent).toBeGreaterThan(5);
    }
  });

  it('switches at the inclusive 5% blended-cost boundary', () => {
    const result = evaluateSuccessor(proposal);
    expect(result).toMatchObject({
      action: 'switch',
      modelId: '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    });
    if (result.action === 'switch') expect(result.deltaPercent).toBeCloseTo(5);
  });

  it('ignores models outside the policy and proposals without a successor', () => {
    expect(
      evaluateSuccessor({ ...proposal, currentModelFamily: 'zai:glm' })
    ).toEqual({ action: 'ignore' });
    expect(evaluateSuccessor({ ...proposal, successor: null })).toEqual({
      action: 'ignore',
    });
  });

  it('records the confirmed threshold and keeps the policy event-only', () => {
    const routing = JSON.parse(
      readFileSync(resolve(process.cwd(), 'lib/ai/routing.json'), 'utf8')
    );
    const registry = JSON.parse(
      readFileSync(
        resolve(process.cwd(), '../../ops/models/task-registry.json'),
        'utf8'
      )
    );
    expect(routing.successorPolicy.status).toBe(SUCCESSOR_POLICY.status);
    expect(routing.successorPolicy.confirmedAt).toBe('2026-12-09');
    expect(routing.successorPolicy.confirmation).toContain(
      'Tim approved the +5% blended per-token cost cap on 2026-12-09'
    );
    expect(routing.successorPolicy.maxBlendedDeltaPercent).toBe(5);
    expect(routing.successorPolicy.coveredModelFamilies).toEqual(
      SUCCESSOR_POLICY.coveredModelFamilies
    );
    expect(routing.successorPolicy.trigger).toMatch(/event only/u);
    expect(routing.successorPolicy.trigger).toMatch(/no cron; no polling/u);
    expect(routing.successorPolicy.activation).toContain('inactive');
    expect(registry.successorPolicy.status).toBe(SUCCESSOR_POLICY.status);
    expect(registry.successorPolicy.confirmedAt).toBe('2026-12-09');
    expect(registry.successorPolicy.thresholdStatus).toBe(
      'confirmed-by-tim-2026-12-09'
    );
    expect(registry.successorPolicy.trigger).toMatch(/no cron; no polling/u);
  });
});
