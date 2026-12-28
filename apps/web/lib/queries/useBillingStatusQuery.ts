'use client';

import { focusManager, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  type PaidCapabilities,
  resolveStatusPlan,
} from '@/lib/entitlements/effective-plan';
import { FREQUENT_BACKGROUND_CACHE } from './cache-strategies';
import { createQueryFn } from './fetch';
import { queryKeys } from './keys';
import { classifiedRetryDelay, createClassifiedRetry } from './retry-policy';

export interface BillingStatusData {
  cardFailed?: boolean;
  isPro: boolean;
  plan: string | null;
  hasStripeCustomer: boolean;
  stripeSubscriptionId: string | null;
  stale: boolean;
  staleReason: string | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  paidCapabilities?: PaidCapabilities;
  trialNotificationsSent: number;
}

interface BillingStatusResponse {
  cardFailed?: boolean;
  isPro?: boolean;
  plan?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  paidCapabilities?: PaidCapabilities;
  trialNotificationsSent?: number;
  _stale?: boolean;
  _staleReason?: string;
}

// Create the base fetch function using createQueryFn for consistent error handling
const fetchBillingStatusRaw = createQueryFn<BillingStatusResponse>(
  '/api/billing/status'
);

// Transform raw response to normalized data
async function fetchBillingStatus({
  signal,
}: {
  signal?: AbortSignal;
}): Promise<BillingStatusData> {
  const payload = await fetchBillingStatusRaw({ signal });

  const { plan, isPro } = resolveStatusPlan(payload ?? {});
  return {
    isPro,
    cardFailed: !isPro && !payload?._stale && payload?.cardFailed === true,
    // Effective plan: also corrects stale cached payloads that carry a raw plan.
    plan: payload?.plan ? plan : null,
    paidCapabilities: payload?.paidCapabilities,
    hasStripeCustomer: Boolean(payload?.stripeCustomerId),
    stripeSubscriptionId: payload?.stripeSubscriptionId ?? null,
    stale: Boolean(payload?._stale),
    staleReason: payload?._staleReason ?? null,
    trialStartedAt: payload?.trialStartedAt ?? null,
    trialEndsAt: payload?.trialEndsAt ?? null,
    trialNotificationsSent: payload?.trialNotificationsSent ?? 0,
  };
}

// Shared query options for billing status queries
// Exported for SSR prefetching in app shell layout
export const billingStatusQueryOptions = {
  queryKey: queryKeys.billing.status(),
  queryFn: fetchBillingStatus,
  // FREQUENT_BACKGROUND_CACHE (refetchOnMount:false + no focus) for shell chrome.
  // Prevents duplicate /api/billing/status calls on dashboard route transitions
  // while keeping 1m stale for freshness (JOV-2201).
  ...FREQUENT_BACKGROUND_CACHE,
  // Billing endpoint can return 503 when billing systems are transiently down.
  // Allow 1 retry with backoff for transient failures (5xx/429/408).
  // Don't retry 4xx client errors — they won't self-heal.
  retry: createClassifiedRetry(1),
  retryDelay: classifiedRetryDelay,
} as const;

/**
 * Query hook for fetching user billing status.
 *
 * Replaces the manual useBillingStatus hook with TanStack Query benefits:
 * - Automatic caching (1 min stale via FREQUENT_BACKGROUND_CACHE for shell)
 * - Background refetching (no mount/focus spam on route transitions)
 * - Deduplication of concurrent requests
 * - Optimistic UI support via queryClient
 *
 * @example
 * function BillingBadge() {
 *   const { data, isLoading, error } = useBillingStatusQuery();
 *
 *   if (isLoading) return <Spinner />;
 *   if (error) return <ErrorMessage />;
 *
 *   return data?.isPro ? <ProBadge /> : null;
 * }
 */
export function useBillingStatusQuery(options?: { enabled?: boolean }) {
  const { enabled = true } = options ?? {};

  const result = useQuery<BillingStatusData, Error>({
    ...billingStatusQueryOptions,
    enabled,
    refetchOnWindowFocus: query =>
      query.state.data?.cardFailed ? 'always' : false,
  });
  // Returning from Stripe can race the grant webhook. Recheck with backoff
  // while this tab is visible, and stop on recovery or loss of focus.
  const { refetch, data } = result;
  useEffect(() => {
    if (!enabled || !data?.cardFailed) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 10000;
    function schedule() {
      clearTimeout(timer);
      if (!focusManager.isFocused()) return;
      timer = setTimeout(() => {
        void refetch({ cancelRefetch: false });
        delay = Math.min(delay * 2, 300000);
        schedule();
      }, delay);
    }
    schedule();
    const unsubscribe = focusManager.subscribe(schedule);
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [data?.cardFailed, enabled, refetch]);
  return result;
}

/**
 * Lightweight hook that only subscribes to the isPro status.
 * Components using this will only re-render when isPro changes,
 * not when other billing fields change.
 *
 * @example
 * function UpgradeButton() {
 *   const { data: isPro, isLoading } = useIsPro();
 *   if (isLoading || isPro) return null;
 *   return <Button>Upgrade to Pro</Button>;
 * }
 */
export function useIsPro() {
  return useQuery({
    ...billingStatusQueryOptions,
    select: data => data.isPro,
  });
}
