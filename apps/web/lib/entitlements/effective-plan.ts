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
    if (trialEndsAt && new Date(trialEndsAt).getTime() > Date.now()) {
      return 'trial';
    }
    // A payer whose stored plan still says trial keeps what they paid for.
    return isPro ? 'pro' : 'free';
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
  const { trialEndsAt } = status;
  const paid = Boolean(status.isPro);
  const legacyTrial =
    !status.paidCapabilities && status.plan === 'free' && !paid && trialEndsAt;
  const plan = getEffectivePlan(
    legacyTrial ? 'trial' : status.plan,
    paid,
    trialEndsAt
  );
  // An active trial is not a paid plan.
  return { isPro: paid && plan !== 'trial', plan };
}
