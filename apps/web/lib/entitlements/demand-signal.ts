/**
 * Demand-signal logging for expected plan/entitlement denials (JOV-3861).
 *
 * Blocked upgrade attempts are product signal, not errors. Persist a breadcrumb
 * + structured analytics event so Eve/ops can rank paywall demand without
 * polluting Sentry error volume. Full re-engagement ledger is JOV-3382.
 */

import * as Sentry from '@sentry/nextjs';
import { trackServerEvent } from '@/lib/server-analytics';
import { logger } from '@/lib/utils/logger';
import { denialMessage } from './surfaces';
import {
  type EntitlementSurface,
  type EntitlementVerdict,
  toDenialSignal,
} from './verdict';

export type EntitlementDenialSource =
  | 'chat-tool-throw'
  | 'chat-tool-locked-stub'
  | 'server-action'
  | 'api-route'
  | 'service';

export interface EntitlementDenialSignal {
  readonly gate: string;
  readonly source: EntitlementDenialSource;
  readonly toolName?: string;
  readonly code?: string;
  readonly planRequired?: string;
  readonly userId?: string | null;
  readonly message?: string;
  readonly surface?: EntitlementSurface;
  readonly currentPlan?: string | null;
  readonly used?: number | null;
  readonly limit?: number | null;
}

/**
 * Log an expected entitlement denial as demand signal (never as a Sentry error).
 */
export async function logEntitlementDenial(
  signal: EntitlementDenialSignal
): Promise<void> {
  const data = {
    gate: signal.gate,
    source: signal.source,
    toolName: signal.toolName ?? null,
    code: signal.code ?? null,
    planRequired: signal.planRequired ?? null,
    userId: signal.userId ?? null,
    message: signal.message ?? null,
    surface: signal.surface ?? null,
    currentPlan: signal.currentPlan ?? null,
    used: signal.used ?? null,
    limit: signal.limit ?? null,
  };

  logger.info('[entitlement-denial] plan gate denied', data);

  Sentry.addBreadcrumb({
    category: 'entitlement-denial',
    message: 'plan_gate_denied',
    level: 'info',
    data,
  });

  await trackServerEvent(
    'entitlement_denial',
    data,
    signal.userId ?? undefined
  );
}

/**
 * Log a denied verdict: `toDenialSignal()` through `logEntitlementDenial()`,
 * so every surface lands in the same `entitlement_denial` stream with the
 * plan the registry says unlocks it and usage against the limit.
 */
export async function logDeniedVerdict(
  verdict: Extract<EntitlementVerdict, { allowed: false }>,
  context: Parameters<typeof toDenialSignal>[1] & {
    readonly source: EntitlementDenialSource;
  }
): Promise<void> {
  const signal = toDenialSignal(verdict, context);
  await logEntitlementDenial({
    gate: signal.gate,
    source: context.source,
    surface: signal.surface,
    code: signal.code,
    planRequired: signal.planRequired ?? undefined,
    currentPlan: signal.currentPlan,
    used: signal.used,
    limit: signal.limit,
    userId: signal.userId,
    toolName: signal.toolName,
    message: denialMessage(verdict),
  });
}
