'use client';

import { useBillingStatusQuery } from '@/lib/queries';
import { FetchError } from '@/lib/queries/fetch';
import { usePlanGate } from '@/lib/queries/usePlanGate';

export function isPixelAccessDeniedError(error: unknown): boolean {
  return error instanceof FetchError && error.status === 403;
}

export function useSettingsAdPixelsAccess(isProOverride?: boolean) {
  const {
    canAccessAdPixels,
    isLoading: isPlanLoading,
    isError: isPlanError,
  } = usePlanGate();
  const { refetch: refetchBilling } = useBillingStatusQuery();
  const canAccess =
    typeof isProOverride === 'boolean' ? isProOverride : canAccessAdPixels;
  const pixelsQueryEnabled = !isPlanLoading && !isPlanError && canAccess;

  return {
    canAccess,
    pixelsQueryEnabled,
    isPlanLoading,
    isPlanError,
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
