'use client';

// @coverage-via apps/web/tests/unit/components/features/admin/hud/OvieShippingStateCard.test.tsx
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  createEmptyShippingStateView,
  SHIPPING_STATE_CLOCK_UNCERTAINTY_MS,
} from '@/lib/ovie/shipping-state-client';
import {
  EMPTY_OPERATIONAL_FEED,
  expireHudShippingState,
  observeHudShippingState,
  SHIPPING_STATE_REFETCH_MS,
  shippingStateOptions,
} from '@/lib/queries/shipping-state';

export {
  type HudShippingSnapshot,
  hudShippingStateRetentionForTests,
  resetHudShippingStateForTests,
} from '@/lib/queries/shipping-state';

export function useHudShippingStateQuery(kioskToken: string | null) {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...shippingStateOptions(kioskToken),
    select: observation => observation.hud,
    staleTime: 0,
    // data-arch-allow: Upstream shipping measurements have no browser event feed.
    refetchInterval: SHIPPING_STATE_REFETCH_MS,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => observeHudShippingState(kioskToken), [kioskToken]);

  useEffect(() => {
    const view = query.data?.view;
    if (view?.connection !== 'connected' || !view.freshnessDeadlineAt) return;
    const deadline =
      Date.parse(view.freshnessDeadlineAt) +
      SHIPPING_STATE_CLOCK_UNCERTAINTY_MS;
    if (!Number.isFinite(deadline)) return;
    const expire = () => expireHudShippingState(queryClient, kioskToken);
    const delay = deadline - Date.now();
    if (delay <= 0) {
      expire();
      return;
    }
    const timeout = globalThis.setTimeout(expire, delay + 1);
    return () => globalThis.clearTimeout(timeout);
  }, [kioskToken, query.data?.view, queryClient]);

  return {
    view: query.data?.view ?? createEmptyShippingStateView(),
    operationalTasks: query.data?.operationalTasks ?? EMPTY_OPERATIONAL_FEED,
    isPending: query.isPending && !query.data,
    isFetching: query.isFetching,
    operationalRequestState: query.data?.operationalRequestState ?? 'idle',
    refetch: query.refetch,
  };
}
