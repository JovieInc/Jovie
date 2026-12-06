import {
  type QueryCache,
  type QueryClient,
  queryOptions,
} from '@tanstack/react-query';
import { APP_ROUTES } from '@/constants/routes';
import { reportOvieHomePanelError } from '@/lib/ovie/home/panel-alerts';
import { countLabel, type OUpdateSpec } from '@/lib/ovie/o-updates';
import {
  parseShippingCockpitProjection,
  type ShippingCockpitProjection,
  shippingCockpitProjectionIssue,
} from '@/lib/ovie/shipping-state/client';
import {
  applyShippingStateRead,
  createShippingMachine,
  expireShippingStateIfNeeded,
  SHIPPING_STATE_CACHE_GC_MS,
  SHIPPING_STATE_POLL_INTERVAL_MS,
  SHIPPING_STATE_REQUEST_TIMEOUT_MS,
  type ShippingMachineState,
  type ShippingStateView,
  shippingStateReadFromHttp,
} from '@/lib/ovie/shipping-state-client';
import { REALTIME_CACHE } from './cache-strategies';
import { queryKeys } from './keys';

export const SHIPPING_STATE_REFETCH_MS = SHIPPING_STATE_POLL_INTERVAL_MS;

type OperationalTaskFeed = ShippingCockpitProjection['operationalTasks'];
type OperationalRequestState = 'idle' | 'error';

export type HudShippingSnapshot = {
  readonly view: ShippingStateView;
  readonly operationalTasks: OperationalTaskFeed;
  readonly operationalRequestState: OperationalRequestState;
};

export const EMPTY_OPERATIONAL_FEED: OperationalTaskFeed = {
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
const subscribedCaches = new WeakSet<QueryCache>();

function tokenKey(kioskToken: string | null): string {
  return kioskToken ?? '';
}

function forgetHudShippingState(key: string): void {
  shippingMachines.delete(key);
  lastOperationalTasks.delete(key);
}

function retainHudShippingStateUntilQueryRemoval(cache: QueryCache): void {
  if (subscribedCaches.has(cache)) return;
  subscribedCaches.add(cache);
  cache.subscribe(event => {
    if (event.type !== 'removed') return;
    const { queryKey } = event.query;
    const [scope, dataset] = queryKeys.ovie.shippingState();
    if (queryKey[0] !== scope || queryKey[1] !== dataset) return;
    const token = queryKey[2];
    forgetHudShippingState(tokenKey(typeof token === 'string' ? token : null));
  });
}

export function observeHudShippingState(kioskToken: string | null) {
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
}

export function expireHudShippingState(
  queryClient: QueryClient,
  kioskToken: string | null
): void {
  const key = tokenKey(kioskToken);
  const current = shippingMachines.get(key);
  if (!current) return;
  const next = expireShippingStateIfNeeded(current, Date.now());
  if (next === current) return;
  shippingMachines.set(key, next);
  queryClient.setQueryData(
    shippingStateOptions(kioskToken).queryKey,
    observation =>
      observation
        ? { ...observation, hud: { ...observation.hud, view: next.view } }
        : undefined
  );
}

/** Test-only: the shipping machine is shared by every HUD observer. */
export function resetHudShippingStateForTests(): void {
  shippingMachines.clear();
  lastOperationalTasks.clear();
  shippingObservers.clear();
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

type ShippingObservation = { readonly hud: HudShippingSnapshot } & (
  | { readonly projection: ShippingCockpitProjection }
  | { readonly error: string }
);

/** PRs merged since the previous read. */
export const shippedUpdate: OUpdateSpec<HudShippingSnapshot> = {
  key: 'ovie.shipped',
  label: countLabel('change shipped', 'changes shipped'),
  href: APP_ROUTES.ADMIN_SHIPPING,
  countChanged: (previous, next) => {
    const seen = new Set(
      (previous.view.delivery.merges.recent ?? []).map(
        pr => `${pr.repo}#${pr.number}`
      )
    );
    return (next.view.delivery.merges.recent ?? []).filter(
      pr => !seen.has(`${pr.repo}#${pr.number}`)
    ).length;
  },
};

/** Linear tasks that arrived or moved to another workflow state. */
export const linearUpdate: OUpdateSpec<HudShippingSnapshot> = {
  key: 'ovie.linear',
  label: countLabel('task moved', 'tasks moved'),
  href: APP_ROUTES.ADMIN_SHIPPING,
  countChanged: (previous, next) => {
    const before = new Map(
      previous.operationalTasks.tasks.map(task => [task.id, task.workflowState])
    );
    return next.operationalTasks.tasks.filter(
      task => before.get(task.id) !== task.workflowState
    ).length;
  },
};

const shippingUpdates = [shippedUpdate, linearUpdate].map(spec => ({
  ...spec,
  countChanged: (previous: ShippingObservation, next: ShippingObservation) =>
    spec.countChanged?.(previous.hud, next.hud) ?? 0,
}));

/** HUD needs a snapshot even when a read fails. Shipping tables use the
 * validated projection and surface the same read failure as a query error. */
function selectShippingProjection(observation: ShippingObservation) {
  if ('error' in observation) throw new Error(observation.error);
  return observation.projection;
}

export function shippingStateOptions(kioskToken: string | null = null) {
  return queryOptions({
    ...REALTIME_CACHE,
    queryKey: queryKeys.ovie.shippingState(kioskToken),
    queryFn: async ({ client, signal }): Promise<ShippingObservation> => {
      retainHudShippingStateUntilQueryRemoval(client.getQueryCache());
      const key = tokenKey(kioskToken);
      const machine = shippingMachines.get(key) ?? createShippingMachine();
      const path = '/api/hud/shipping-state';
      const url = kioskToken
        ? new URL(
            path + '?' + new URLSearchParams({ kiosk: kioskToken }),
            globalThis.location.origin
          )
        : path;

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
        return {
          hud: snapshotFor(key, next.view, 'error'),
          error: 'Shipping observation unavailable',
        };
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
      if (response.status === 401 || response.status === 403) {
        lastOperationalTasks.delete(key);
      }
      const projection = response.ok
        ? parseShippingCockpitProjection(payload)
        : null;
      if (response.ok && !projection) {
        reportOvieHomePanelError(
          'shipping-projection',
          shippingCockpitProjectionIssue(payload) ?? 'unknown'
        );
      }
      const hud = snapshotFor(
        key,
        next.view,
        projection ? 'idle' : 'error',
        projection?.operationalTasks
      );
      if (projection) return { hud, projection };
      return {
        hud,
        error: response.ok
          ? 'Shipping receipt could not be validated'
          : `Shipping observation unavailable (${response.status})`,
      };
    },
    staleTime: SHIPPING_STATE_REFETCH_MS,
    gcTime: SHIPPING_STATE_CACHE_GC_MS,
    retry: false,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    meta: { oUpdate: shippingUpdates },
  });
}

const sessionShippingStateOptions = shippingStateOptions();

export const shippingStateQueryOptions = {
  ...sessionShippingStateOptions,
  select: selectShippingProjection,
  placeholderData: (previous: ShippingObservation | undefined) => previous,
};
