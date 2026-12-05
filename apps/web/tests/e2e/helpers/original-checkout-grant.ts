export interface ExpectedCheckoutGrant {
  readonly eventId: string;
  readonly customerId: string;
  readonly subscriptionId: string;
  readonly priceId: string;
  readonly profileId: string;
  readonly appSha: string | undefined;
  readonly deploymentId: string | undefined;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** A shared Preview database is not evidence of the webhook handler's build. */
export function assertOriginalCheckoutGrant(
  value: unknown,
  expected: ExpectedCheckoutGrant
): void {
  const grant = record(value);
  const runtime = record(grant.webhookRuntime);
  const state = record(grant.grantState);
  if (
    !/^[a-f0-9]{40}$/.test(expected.appSha ?? '') ||
    !/^dpl_[A-Za-z0-9]+$/.test(expected.deploymentId ?? '') ||
    runtime.commitSha !== expected.appSha ||
    runtime.deploymentId !== expected.deploymentId ||
    runtime.environment !== 'preview'
  ) {
    throw new Error(
      'Original provider grant must identify the exact certified Preview handler build'
    );
  }
  if (
    grant.eventId !== expected.eventId ||
    grant.eventType !== 'checkout.session.completed' ||
    !grant.processedAt ||
    grant.eventCount !== 1 ||
    grant.grantCount !== 1 ||
    grant.isPro !== true ||
    grant.plan !== 'pro' ||
    grant.customerId !== expected.customerId ||
    grant.subscriptionId !== expected.subscriptionId ||
    grant.priceId !== expected.priceId ||
    grant.profileId !== expected.profileId ||
    state.isPro !== true ||
    state.plan !== 'pro' ||
    state.stripeCustomerId !== expected.customerId ||
    state.stripeSubscriptionId !== expected.subscriptionId ||
    state.stripePriceId !== expected.priceId
  ) {
    throw new Error(
      'Original provider event must persist exactly one matching paid grant'
    );
  }
}
