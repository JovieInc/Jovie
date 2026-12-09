import { computeRatePercent } from '@/lib/analytics/metrics';

export const SUCCESSOR_POLICY = {
  status: 'draft-pending-tim-confirmation',
  coveredModelFamilies: ['zai:glm-flash', 'deepseek:flash'],
  modelFamilyMap: 'ops/registry/capacity.json#modelFamilies.families',
  maxBlendedDeltaPercent: 5,
  flagTo: 'Tim',
} as const;

export type ModelPricing = {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
};

export type UsageMix = {
  inputTokens: number;
  outputTokens: number;
};

export type SuccessorProposal = {
  currentModelFamily: string;
  currentModelId: string;
  currentPricing?: ModelPricing | null;
  successor?: {
    modelId: string;
    pricing?: ModelPricing | null;
  } | null;
  usage?: UsageMix | null;
  pricingCheck?: 'passed' | 'failed';
};

function isUsablePricing(
  pricing: ModelPricing | null | undefined
): pricing is ModelPricing {
  return (
    pricing !== null &&
    pricing !== undefined &&
    Number.isFinite(pricing.inputUsdPerMillion) &&
    pricing.inputUsdPerMillion > 0 &&
    Number.isFinite(pricing.outputUsdPerMillion) &&
    pricing.outputUsdPerMillion > 0
  );
}

function outputShare(usage: UsageMix | null | undefined): number | undefined {
  if (
    !usage ||
    !Number.isFinite(usage.inputTokens) ||
    !Number.isFinite(usage.outputTokens) ||
    usage.inputTokens < 0 ||
    usage.outputTokens < 0
  ) {
    return undefined;
  }
  const total = usage.inputTokens + usage.outputTokens;
  return total > 0 ? usage.outputTokens / total : undefined;
}

function blendedCost(pricing: ModelPricing, outputWeight: number): number {
  return (
    pricing.inputUsdPerMillion * (1 - outputWeight) +
    pricing.outputUsdPerMillion * outputWeight
  );
}

function refuse(reason: string, deltaPercent: number | null = null) {
  return {
    action: 'refuse-and-flag',
    reason,
    deltaPercent,
    flagTo: SUCCESSOR_POLICY.flagTo,
  } as const;
}

export function evaluateSuccessor(proposal: SuccessorProposal) {
  const { currentModelFamily, currentPricing, successor, usage } = proposal;
  if (
    !SUCCESSOR_POLICY.coveredModelFamilies.includes(
      currentModelFamily as (typeof SUCCESSOR_POLICY.coveredModelFamilies)[number]
    ) ||
    !successor?.modelId.trim() ||
    successor.modelId === proposal.currentModelId
  ) {
    return { action: 'ignore' } as const;
  }

  if (
    proposal.pricingCheck !== 'passed' ||
    !isUsablePricing(currentPricing) ||
    !isUsablePricing(successor.pricing)
  ) {
    return refuse(
      proposal.pricingCheck === 'failed'
        ? 'pricing-check-failed'
        : 'pricing-unavailable'
    );
  }

  const outputWeight = outputShare(usage);
  if (outputWeight === undefined) return refuse('usage-unavailable');

  const current = blendedCost(currentPricing, outputWeight);
  const proposed = blendedCost(successor.pricing, outputWeight);
  const maximumCost =
    current * (1 + SUCCESSOR_POLICY.maxBlendedDeltaPercent / 100);
  const deltaPercent = computeRatePercent(proposed - current, current, 12);
  if (
    !Number.isFinite(deltaPercent) ||
    !Number.isFinite(current) ||
    !Number.isFinite(proposed) ||
    current <= 0 ||
    proposed <= 0
  ) {
    return refuse('pricing-unavailable');
  }

  const roundingAllowance = 16 * Number.EPSILON * Math.max(current, proposed);
  if (proposed > maximumCost + roundingAllowance) {
    return refuse('above-spend-limit', deltaPercent);
  }

  return {
    action: 'switch',
    modelId: successor.modelId,
    deltaPercent,
  } as const;
}
