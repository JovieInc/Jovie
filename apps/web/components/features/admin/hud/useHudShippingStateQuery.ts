'use client';

// @coverage-via apps/web/tests/unit/components/features/admin/hud/OvieShippingStateCard.test.tsx
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { reportOvieHomePanelError } from '@/lib/ovie/home/panel-alerts';
import type { ShippingCockpitProjection } from '@/lib/ovie/shipping-state/client';
import {
  parseShippingCockpitProjection,
  shippingCockpitProjectionIssue,
} from '@/lib/ovie/shipping-state/client';
import {
  applyShippingStateRead,
  createEmptyShippingStateView,
  createShippingMachine,
  expireShippingStateIfNeeded,
  SHIPPING_STATE_CACHE_GC_MS,
  SHIPPING_STATE_CLOCK_UNCERTAINTY_MS,
  SHIPPING_STATE_POLL_INTERVAL_MS,
  SHIPPING_STATE_REQUEST_TIMEOUT_MS,
  type ShippingMachineState,
  type ShippingStateView,
  shippingStateReadFromHttp,
} from '@/lib/ovie/shipping-state-client';
import { REALTIME_CACHE } from '@/lib/queries/cache-strategies';
import { shippingStateQueryOptions } from '@/lib/queries/shipping-state';
import { linearUpdate, shippedUpdate } from './useOUpdateOptIns';

type OperationalTaskFeed = ShippingCockpitProjection['operationalTasks'];
type OperationalRequestState = 'idle' | 'error';

export type HudShippingSnapshot = {
  readonly view: ShippingStateView;
  readonly operationalTasks: OperationalTaskFeed;
  readonly operationalRequestState: OperationalRequestState;
};

const EMPTY_OPERATIONAL_FEED: OperationalTaskFeed = {
  canonicalSource: 'linear',
  cacheMode: 'local-reconciled',
  syncState: 'syncing',
  sourceId: 'lane-pull-requests',
  observedAt: null,
  lastSyncedAt: null,
  freshnessDeadline: null,
  tasks: [],
  deltas: [],
};

const shippingMachines = new Map<string, ShippingMachineState>();
const lastOperationalTasks = new Map<string, OperationalTaskFeed>();
const shippingObservers = new Map<string, number>();
const subscribedCaches = new WeakSet<object>();
const pollFailures = new Map<string, number>();

/** Ceiling for the failing-poll backoff; one minute is far below a human's patience for a broken HUD. */
const HUD_POLL_MAX_BACKOFF_MS = 60_000;

function recordHudPollSignal(key: string, ok: boolean): void {
  if (ok) {
    pollFailures.delete(key);
    return;
  }
  pollFailures.set(key, Math.min((pollFailures.get(key) ?? 0) + 1, 8));
}

/**
 * Poll cadence for one HUD observer (JOV billing: every tick is a billed
 * function invocation).
 *
 * `unauthorized` is terminal for the interval. It means the request carried no
 * kiosk token and no admin session, so no amount of retrying changes the
 * answer: the client used to re-ask every 6s forever, which is ~14k billed
 * invocations a day for one unauthenticated signage tab. Recovery stays
 * possible without the loop — window focus, reconnect and the exposed
 * `refetch` all still probe, and any success restores the normal cadence.
 *
 * A failing backend backs off exponentially so a broken source costs a few
 * probes a minute instead of ten.
 */
export function hudShippingPollIntervalMs(
  snapshot: HudShippingSnapshot | undefined,
  consecutiveFailures: number
): number | false {
  if (snapshot?.view.connection === 'unauthorized') return false;
  if (consecutiveFailures <= 0) return SHIPPING_STATE_POLL_INTERVAL_MS;
  const backoff = SHIPPING_STATE_POLL_INTERVAL_MS * 2 ** consecutiveFailures;
  return Math.min(backoff, HUD_POLL_MAX_BACKOFF_MS);
}

function tokenKey(kioskToken: string | null): string {
  return kioskToken ?? '';
}

function forgetHudShippingState(key: string): void {
  shippingMachines.delete(key);
  lastOperationalTasks.delete(key);
  pollFailures.delete(key);
}

function retainHudShippingStateUntilQueryRemoval(cache: {
  subscribe: (
    listener: (event: {
      type: string;
      query: { queryKey: readonly unknown[] };
    }) => void
  ) => () => void;
}): void {
  if (subscribedCaches.has(cache)) return;
  subscribedCaches.add(cache);
  cache.subscribe(event => {
    if (event.type !== 'removed') return;
    const { queryKey } = event.query;
    if (queryKey[0] !== 'hud' || queryKey[1] !== 'shipping-state') return;
    const token = queryKey[2];
    forgetHudShippingState(tokenKey(typeof token === 'string' ? token : null));
  });
}

/** Test-only: the shipping machine is shared by every HUD observer. */
export function resetHudShippingStateForTests(): void {
  shippingMachines.clear();
  lastOperationalTasks.clear();
  shippingObservers.clear();
  pollFailures.clear();
}

/** Test-only: module maps must not outlive the query that filled them. */
export function hudShippingStateRetentionForTests(): {
  machines: number;
  operationalFeeds: number;
} {
  return {
    machines: shippingMachines.size,
    operationalFeeds: lastOperationalTasks.size,
  };
}

function snapshotFor(
  key: string,
  view: ShippingStateView,
  operationalRequestState: OperationalRequestState,
  operationalTasks?: OperationalTaskFeed
): HudShippingSnapshot {
  if (operationalTasks) lastOperationalTasks.set(key, operationalTasks);
  return {
    view,
    operationalTasks: lastOperationalTasks.get(key) ?? EMPTY_OPERATIONAL_FEED,
    operationalRequestState,
  };
}

/**
 * One poll of `/api/hud/shipping-state` for the delivery card and the
 * operational task list. The machine is keyed by kiosk token so two
 * observers share a query function without diverging refs.
 */
export function useHudShippingStateQuery(kioskToken: string | null) {
  const queryClient = useQueryClient();
  retainHudShippingStateUntilQueryRemoval(queryClient.getQueryCache());

  useEffect(() => {
    const key = tokenKey(kioskToken);
    shippingObservers.set(key, (shippingObservers.get(key) ?? 0) + 1);
    return () => {
      const remaining = (shippingObservers.get(key) ?? 1) - 1;
      if (remaining > 0) {
        shippingObservers.set(key, remaining);
        return;
      }
      shippingObservers.delete(key);
      forgetHudShippingState(key);
    };
  }, [kioskToken]);

  const query = useQuery({
    queryKey: ['hud', 'shipping-state', kioskToken],
    queryFn: async ({ signal }) => {
      const requestToken = kioskToken;
      const key = tokenKey(requestToken);
      const machine = shippingMachines.get(key) ?? createShippingMachine();
      const url = new URL(
        '/api/hud/shipping-state',
        globalThis.location.origin
      );
      if (kioskToken) url.searchParams.set('kiosk', kioskToken);

      const requestController = new AbortController();
      const abortRequest = () => requestController.abort();
      signal.addEventListener('abort', abortRequest, { once: true });
      let timedOut = false;
      const timeout = globalThis.setTimeout(() => {
        timedOut = true;
        requestController.abort();
      }, SHIPPING_STATE_REQUEST_TIMEOUT_MS);
      let response: Response;
      let payload: unknown = null;
      try {
        response = await fetch(url, {
          signal: requestController.signal,
          cache: 'no-store',
        });
        try {
          payload = await response.json();
        } catch (error) {
          if (requestController.signal.aborted) throw error;
        }
      } catch {
        if (signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const now = Date.now();
        const next = expireShippingStateIfNeeded(
          applyShippingStateRead(
            machine,
            { kind: timedOut ? 'timeout' : 'disconnected' },
            now
          ),
          now
        );
        shippingMachines.set(key, next);
        recordHudPollSignal(key, false);
        return snapshotFor(key, next.view, 'error');
      } finally {
        globalThis.clearTimeout(timeout);
        signal.removeEventListener('abort', abortRequest);
      }

      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const now = Date.now();
      const next = expireShippingStateIfNeeded(
        applyShippingStateRead(
          machine,
          shippingStateReadFromHttp(response.status, payload),
          now
        ),
        now
      );
      shippingMachines.set(key, next);
      recordHudPollSignal(key, response.ok);
      if (response.status === 401 || response.status === 403) {
        lastOperationalTasks.delete(key);
        return snapshotFor(key, next.view, 'error');
      }
      const parsed = response.ok
        ? parseShippingCockpitProjection(payload)
        : null;
      if (response.ok && !parsed) {
        reportOvieHomePanelError(
          'shipping-projection',
          shippingCockpitProjectionIssue(payload) ?? 'unknown'
        );
      }
      // Seed the Shipping page observers so Home → Shipping does not start a
      // second /api/hud/shipping-state waterfall for the same receipt.
      if (parsed) {
        queryClient.setQueryData(shippingStateQueryOptions.queryKey, parsed);
      }
      return snapshotFor(
        key,
        next.view,
        parsed ? 'idle' : 'error',
        parsed?.operationalTasks
      );
    },
    ...REALTIME_CACHE,
    placeholderData: (previousData, previousQuery) => {
      if (!previousQuery || previousQuery.queryKey[2] !== kioskToken) {
        return undefined;
      }
      return previousData;
    },
    staleTime: 0,
    gcTime: SHIPPING_STATE_CACHE_GC_MS,
    refetchInterval: query =>
      hudShippingPollIntervalMs(
        query.state.data,
        pollFailures.get(tokenKey(kioskToken)) ?? 0
      ),
    refetchIntervalInBackground: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: false,
    meta: { oUpdate: [shippedUpdate, linearUpdate] },
  });

  useEffect(() => {
    const view = query.data?.view;
    if (view?.connection !== 'connected' || !view.freshnessDeadlineAt) return;
    const deadline =
      Date.parse(view.freshnessDeadlineAt) +
      SHIPPING_STATE_CLOCK_UNCERTAINTY_MS;
    if (!Number.isFinite(deadline)) return;
    const key = tokenKey(kioskToken);
    const expire = () => {
      const current = shippingMachines.get(key);
      if (!current) return;
      const next = expireShippingStateIfNeeded(current, Date.now());
      if (next === current) return;
      shippingMachines.set(key, next);
      queryClient.setQueryData<HudShippingSnapshot>(
        ['hud', 'shipping-state', kioskToken],
        snapshot => (snapshot ? { ...snapshot, view: next.view } : snapshot)
      );
    };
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
