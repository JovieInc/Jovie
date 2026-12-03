import { describe, expect, it } from 'vitest';
import { evaluateSuccessor } from '../../../../ops/models/successor-policy';

const currentPricing = { inputUsdPerMillion: 1, outputUsdPerMillion: 2 };
const successor = { modelId: 'provider/replacement', pricing: currentPricing };
const proposal = {
  currentModelId: 'zai/glm-5.3-flash',
  currentPricing,
  successor,
  usage: { inputTokens: 4_000, outputTokens: 1_000 },
};

describe('successor spend guard', () => {
  it.each([
    'zai/glm-5.3-flash',
    'deepseek/deepseek-v4.1-flash',
    '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
  ])('permits a same-price replacement for %s', currentModelId => {
    expect(evaluateSuccessor({ ...proposal, currentModelId })).toEqual({
      action: 'switch',
      modelId: successor.modelId,
      deltaPercent: 0,
    });
  });

  it.each([
    { ...proposal, currentModelId: 'provider/uncovered' },
    { ...proposal, currentModelId: 'deepseek/deepseek-v4-flash' },
    { ...proposal, successor: undefined },
    { ...proposal, successor: { ...successor, modelId: '' } },
    {
      ...proposal,
      successor: { ...successor, modelId: proposal.currentModelId },
    },
  ])(
    'ignores a proposal without a covered model and valid replacement',
    event => {
      expect(evaluateSuccessor(event)).toEqual({ action: 'ignore' });
    }
  );

  it.each([
    { ...proposal, currentPricing: null },
    { ...proposal, successor: { modelId: successor.modelId } },
    {
      ...proposal,
      successor: {
        ...successor,
        pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 2 },
      },
    },
    {
      ...proposal,
      successor: {
        ...successor,
        pricing: { inputUsdPerMillion: 1, outputUsdPerMillion: Number.NaN },
      },
    },
    {
      ...proposal,
      currentPricing: {
        inputUsdPerMillion: Number.MIN_VALUE,
        outputUsdPerMillion: Number.MIN_VALUE,
      },
    },
  ])('fails closed when a reliable price comparison is unavailable', event => {
    expect(evaluateSuccessor(event)).toEqual({
      action: 'refuse-and-flag',
      reason: 'pricing-unavailable',
      flagTo: 'Tim',
      deltaPercent: null,
    });
  });

  it.each([
    undefined,
    { inputTokens: 0, outputTokens: 0 },
    { inputTokens: -1, outputTokens: 10 },
  ])('fails closed without a valid measured token mix', usage => {
    expect(evaluateSuccessor({ ...proposal, usage })).toEqual({
      action: 'refuse-and-flag',
      reason: 'usage-unavailable',
      flagTo: 'Tim',
      deltaPercent: null,
    });
  });

  it.each([
    { inputTokens: 100, outputTokens: 0 },
    { inputTokens: 0, outputTokens: 100 },
  ])('accepts measured usage with tokens on one side only', usage => {
    expect(evaluateSuccessor({ ...proposal, usage }).action).toBe('switch');
  });

  it.each([
    { inputUsdPerMillion: 0.95, outputUsdPerMillion: 2 },
    { inputUsdPerMillion: 1, outputUsdPerMillion: 2.3 },
  ])('permits a lower blended cost and an increase of exactly 5%%', pricing => {
    expect(
      evaluateSuccessor({ ...proposal, successor: { ...successor, pricing } })
        .action
    ).toBe('switch');
  });

  it('refuses a blended increase above 5% and returns the delta for Tim', () => {
    const result = evaluateSuccessor({
      ...proposal,
      successor: {
        ...successor,
        pricing: { inputUsdPerMillion: 1, outputUsdPerMillion: 2.36 },
      },
    });

    expect(result).toMatchObject({
      action: 'refuse-and-flag',
      reason: 'above-spend-limit',
      flagTo: 'Tim',
    });
    expect('deltaPercent' in result && result.deltaPercent).toBeCloseTo(6);
  });
});
