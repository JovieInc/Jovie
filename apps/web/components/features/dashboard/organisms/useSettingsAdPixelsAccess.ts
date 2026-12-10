'use client';

import { useBillingStatusQuery } from '@/lib/queries';
import { FetchError } from '@/lib/queries/fetch';
import { usePlanGate } from '@/lib/queries/usePlanGate';

export function isPixelAccessDeniedError(error: unknown): boolean {
  return error instanceof FetchError && error.status === 403;
}

export function resolveSettingsAdPixelsPlanState(input: {
  readonly isProOverride?: boolean;
  readonly canAccessAdPixels: boolean;
  readonly isPlanLoading: boolean;
  readonly isPlanError: boolean;
}): {
  readonly canAccess: boolean;
  readonly pixelsQueryEnabled: boolean;
  readonly isPlanLoading: boolean;
} {
  const hasPlanOverride = typeof input.isProOverride === 'boolean';
  const canAccess = hasPlanOverride
    ? input.isProOverride
    : input.canAccessAdPixels;
  if (hasPlanOverride) {
    return {
      canAccess,
      pixelsQueryEnabled: Boolean(input.isProOverride),
      isPlanLoading: false,
    };
  }
  return {
    canAccess,
    pixelsQueryEnabled: !input.isPlanLoading && !input.isPlanError && canAccess,
    isPlanLoading: input.isPlanLoading,
  };
}

export function useSettingsAdPixelsAccess(isProOverride?: boolean) {
  const hasPlanOverride = typeof isProOverride === 'boolean';
  const {
    canAccessAdPixels,
    isLoading: isPlanLoading,
    isError: isPlanError,
  } = usePlanGate();
  const { refetch: refetchBilling } = useBillingStatusQuery();
  const {
    canAccess,
    pixelsQueryEnabled,
    isPlanLoading: planLoading,
  } = resolveSettingsAdPixelsPlanState({
    isProOverride,
    canAccessAdPixels,
    isPlanLoading,
    isPlanError,
  });

  return {
    canAccess,
    pixelsQueryEnabled,
    isPlanLoading: planLoading,
    isPlanError: hasPlanOverride ? false : isPlanError,
    refetchBilling,
  };
}

export type AdPixelsSectionPhase =
  | 'gated'
  | 'plan-error'
  | 'loading'
  | 'pixels-error'
  | 'ready';

export function resolveAdPixelsSectionPhase(input: {
  readonly pixelsQueryEnabled: boolean;
  readonly isPlanLoading: boolean;
  readonly isPlanError: boolean;
  readonly isPixelsPending: boolean;
  readonly pixelsFetched: boolean;
  readonly isPixelsError: boolean;
  readonly pixelsError: unknown;
  readonly canAccess: boolean;
}): AdPixelsSectionPhase {
  if (!input.pixelsQueryEnabled && !input.isPlanLoading) {
    return 'gated';
  }
  if (
    input.isPixelsError &&
    (isPixelAccessDeniedError(input.pixelsError) || !input.canAccess)
  ) {
    return 'gated';
  }
  if (input.isPlanError) {
    return 'plan-error';
  }
  if (
    input.pixelsQueryEnabled &&
    !input.pixelsFetched &&
    (input.isPixelsPending || input.isPlanLoading)
  ) {
    return 'loading';
  }
  if (input.isPixelsError) {
    return 'pixels-error';
  }
  return 'ready';
}
