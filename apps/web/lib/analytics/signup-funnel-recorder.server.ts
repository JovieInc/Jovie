import 'server-only';

import { and, sql as drizzleSql, eq, ne, or } from 'drizzle-orm';
import { getRetentionDays } from '@/lib/analytics/data-retention';
import { serverAnalyticsEvents } from '@/lib/db/schema/analytics';
import {
  ONBOARDING_FIRST_VALUE_DEFINITION,
  ONBOARDING_FIRST_VALUE_PROOF,
} from '@/lib/onboarding/first-value';
import {
  type ServerAnalyticsEmitOptions,
  trackServerEvent,
} from '@/lib/server-analytics';
import {
  isSignupFunnelStep,
  normalizeFunnelTimingMs,
  normalizeSignupFunnelReason,
  type SignupFunnelId,
  type SignupFunnelStepInput,
} from './signup-funnel';

/**
 * Record one signup funnel step in the first-party server analytics store.
 * Never throws: funnel telemetry must not break the product path it measures.
 */
export async function recordFunnelStep<F extends SignupFunnelId>(
  input: SignupFunnelStepInput<F>,
  options?: ServerAnalyticsEmitOptions & {
    readonly firstValueDefinition?: typeof ONBOARDING_FIRST_VALUE_DEFINITION;
  }
): Promise<void> {
  if (!isSignupFunnelStep(input.funnel, input.step)) return;
  // Readiness is emitted only in the source-ready handoff transaction.
  if (input.step === 'first_action_ready') return;
  const firstValue = input.step === 'first_value';
  if (
    firstValue &&
    (input.surface !== 'server' ||
      options?.firstValueDefinition !== ONBOARDING_FIRST_VALUE_DEFINITION ||
      !options.eventIdentity)
  )
    return;
  try {
    const deliveryOptions: [] | [undefined, ServerAnalyticsEmitOptions] =
      options
        ? [
            undefined,
            {
              eventIdentity: options.eventIdentity,
              occurredAt: options.occurredAt,
            },
          ]
        : [];
    await trackServerEvent(
      'funnel_step',
      {
        ...(firstValue ? ONBOARDING_FIRST_VALUE_PROOF : {}),
        funnel_id: input.funnel,
        step: input.step,
        outcome: input.outcome ?? 'reached',
        surface: input.surface ?? 'server',
        reason:
          input.outcome && input.outcome !== 'reached'
            ? normalizeSignupFunnelReason(input.reason)
            : undefined,
        cohort: input.cohort ?? 'unattributed',
        step_ms: normalizeFunnelTimingMs(input.stepMs),
        entry_ms: normalizeFunnelTimingMs(input.entryMs),
      },
      ...deliveryOptions
    );
  } catch {
    // trackServerEvent reports its own failures to Sentry.
  }
}

/** v3 never combines legacy shell-arrival proxies with source-backed value. */
export function verifiedSignupValueCondition() {
  const props = serverAnalyticsEvents.properties;
  const step = drizzleSql<string | null>`${props}->>'step'`;
  return or(
    and(ne(step, 'first_value'), ne(step, 'first_action_ready')),
    getRetentionDays() >= 7
      ? and(
          eq(drizzleSql<string>`${props}->>'surface'`, 'server'),
          eq(
            drizzleSql<string>`${props}->>'value_definition'`,
            ONBOARDING_FIRST_VALUE_DEFINITION
          )
        )
      : drizzleSql`false`
  );
}
