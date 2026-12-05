import capacity from '../registry/capacity.json' with { type: 'json' };

/** JOV-13153. The routing rule and threshold are PENDING TIM CONFIRMATION. */
export const SUCCESSOR_POLICY = {
  coveredReleases: [
    { family: 'zai:glm-flash', release: '5.3' },
    { family: 'deepseek:flash', release: '4.1' },
  ],
  status: 'pending-tim-confirmation',
  maxIncreasePercent: 5,
  flagTo: 'Tim',
} as const;

const coveredModels = new Set(
  SUCCESSOR_POLICY.coveredReleases.flatMap(({ family, release }) => {
    const { gatewayPrefix, idPattern, members } =
      capacity.modelFamilies.families[family];
    const version = new RegExp(idPattern, 'u');
    return members
      .filter(member => version.exec(member.id)?.[1] === release)
      .flatMap(member =>
        'workersAi' in member && typeof member.workersAi === 'string'
          ? [gatewayPrefix + member.id, member.workersAi]
          : [gatewayPrefix + member.id]
      );
  })
);

interface ModelPricing {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

interface UsageMix {
  inputTokens: number;
  outputTokens: number;
}

interface SuccessorProposal {
  currentModelId: string;
  currentPricing?: ModelPricing | null;
  // The event consumer supplies a candidate only for an explicit replacement.
  successor?: { modelId: string; pricing?: ModelPricing | null } | null;
  usage?: UsageMix | null;
}

function isUsablePricing(
  pricing?: ModelPricing | null
): pricing is ModelPricing {
  return (
    pricing != null &&
    Number.isFinite(pricing.inputUsdPerMillion) &&
    Number.isFinite(pricing.outputUsdPerMillion) &&
    pricing.inputUsdPerMillion > 0 &&
    pricing.outputUsdPerMillion > 0
  );
}

function outputShare(usage?: UsageMix | null): number | undefined {
  if (
    !usage ||
    !Number.isSafeInteger(usage.inputTokens) ||
    !Number.isSafeInteger(usage.outputTokens) ||
    usage.inputTokens < 0 ||
    usage.outputTokens < 0
  ) {
    return undefined;
  }

  const total = usage.inputTokens + usage.outputTokens;
  return total > 0 ? usage.outputTokens / total : undefined;
}

function blendedCost(pricing: ModelPricing, outputWeight: number) {
  return (
    pricing.inputUsdPerMillion * (1 - outputWeight) +
    pricing.outputUsdPerMillion * outputWeight
  );
}

function refuse(
  reason: 'pricing-unavailable' | 'usage-unavailable' | 'above-spend-limit',
  deltaPercent: number | null = null
) {
  return {
    action: 'refuse-and-flag',
    reason,
    deltaPercent,
    flagTo: SUCCESSOR_POLICY.flagTo,
  } as const;
}

/** Evaluate a catalog proposal. The result conveys eligibility to the event consumer. */
export function evaluateSuccessor(proposal: SuccessorProposal) {
  const { currentModelId, currentPricing, successor, usage } = proposal;
  if (
    !coveredModels.has(currentModelId) ||
    !successor?.modelId.trim() ||
    successor.modelId === currentModelId
  ) {
    return { action: 'ignore' } as const;
  }

  if (!isUsablePricing(currentPricing) || !isUsablePricing(successor.pricing)) {
    return refuse('pricing-unavailable');
  }
  const outputWeight = outputShare(usage);
  if (outputWeight === undefined) {
    return refuse('usage-unavailable');
  }

  const current = blendedCost(currentPricing, outputWeight);
  const proposed = blendedCost(successor.pricing, outputWeight);
  const ratio = proposed / current;
  const deltaPercent = (ratio - 1) * 100;
  if (!Number.isFinite(deltaPercent) || current <= 0 || proposed <= 0) {
    return refuse('pricing-unavailable');
  }

  const maxRatio = 1 + SUCCESSOR_POLICY.maxIncreasePercent / 100;
  // Allow a few units of floating-point rounding at the inclusive boundary.
  if (ratio > maxRatio + 4 * Number.EPSILON) {
    return refuse('above-spend-limit', deltaPercent);
  }

  return {
    action: 'switch',
    modelId: successor.modelId,
    deltaPercent,
  } as const;
}
