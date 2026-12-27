/**
 * The plan a user is actually entitled to right now. A stored paid `plan`
 * without an active entitlement (`isPro` false) is Free, so no surface can
 * print a paid plan name next to a Free state.
 */
export function getEffectivePlan(
  plan: string | null | undefined,
  isPro: boolean,
  trialEndsAt?: Date | string | null
): string {
  if (plan === 'trial') {
    return trialEndsAt && new Date(trialEndsAt).getTime() > Date.now()
      ? 'trial'
      : 'free';
  }
  return isPro && plan ? plan : 'free';
}

export interface PaidCapabilities {
  canAutoCreateLinks: boolean;
  canSendNotifications: boolean;
}

/** Paid capabilities were introduced with trial-aware status responses.
 * Only older payloads need recovery from a flattened Free plan.
 */
export function resolveStatusPlan(status: {
  plan?: string | null;
  isPro?: boolean;
  trialEndsAt?: string | null;
  paidCapabilities?: PaidCapabilities;
}) {
  const { plan, trialEndsAt } = status;
  const isPro = Boolean(status.isPro) && plan !== 'trial';
  const legacyTrial =
    !status.paidCapabilities && plan === 'free' && !isPro && trialEndsAt;
  return {
    isPro,
    plan: getEffectivePlan(legacyTrial ? 'trial' : plan, isPro, trialEndsAt),
  };
}
