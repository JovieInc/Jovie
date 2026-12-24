import type { DoorKey } from './doors';
import {
  type AvailabilityContext,
  type AvailabilityReason,
  resolveAvailability,
} from './resolve';

/**
 * OpenFeature-shaped provider over the availability resolver (JOV-17788).
 * The shape matches OpenFeature's `Provider.resolveBooleanEvaluation` and
 * `ResolutionDetails` so the backend can move to any OpenFeature provider
 * later without touching callers. No OpenFeature SDK dependency: the Vercel
 * `flags` SDK (`./server.ts`) is the only runtime it plugs into today.
 */

export const AVAILABILITY_PROVIDER_NAME = 'jovie-availability';

export type AvailabilityResolutionReason =
  | 'STATIC'
  | 'TARGETING_MATCH'
  | 'DISABLED'
  | 'ERROR';

export type AvailabilityErrorCode = 'FLAG_NOT_FOUND' | 'GENERAL';

export interface AvailabilityResolutionDetails {
  readonly value: boolean;
  readonly variant: 'available' | 'hidden' | 'locked';
  readonly reason: AvailabilityResolutionReason;
  readonly errorCode?: AvailabilityErrorCode;
  readonly flagMetadata: Readonly<{ availabilityReason: AvailabilityReason }>;
}

export interface AvailabilityProvider {
  readonly metadata: { readonly name: typeof AVAILABILITY_PROVIDER_NAME };
  resolveBooleanEvaluation(
    flagKey: DoorKey | string,
    defaultValue: boolean,
    context?: AvailabilityContext
  ): Promise<AvailabilityResolutionDetails>;
}

const RESOLUTION_REASONS: Readonly<
  Record<AvailabilityReason, AvailabilityResolutionReason>
> = {
  core: 'STATIC',
  grandfathered: 'STATIC',
  certified: 'TARGETING_MATCH',
  'not-certified': 'DISABLED',
  'entitlement-denied': 'TARGETING_MATCH',
  'ledger-unavailable': 'ERROR',
  'unknown-door': 'ERROR',
};

const ERROR_CODES: Partial<Record<AvailabilityReason, AvailabilityErrorCode>> =
  {
    'ledger-unavailable': 'GENERAL',
    'unknown-door': 'FLAG_NOT_FOUND',
  };

/**
 * `defaultValue` is accepted for OpenFeature parity but never returned: an
 * error resolves hidden (fail closed), not to a caller-chosen default.
 */
export function createAvailabilityProvider(
  defaults: AvailabilityContext = {}
): AvailabilityProvider {
  return {
    metadata: { name: AVAILABILITY_PROVIDER_NAME },
    async resolveBooleanEvaluation(flagKey, _defaultValue, context = {}) {
      const decision = await resolveAvailability(flagKey, {
        ...defaults,
        ...context,
      });
      const errorCode = ERROR_CODES[decision.reason];
      return {
        value: decision.state === 'available',
        variant: decision.state,
        reason: RESOLUTION_REASONS[decision.reason],
        ...(errorCode ? { errorCode } : {}),
        flagMetadata: { availabilityReason: decision.reason },
      };
    },
  };
}
