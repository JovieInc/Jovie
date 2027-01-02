import 'server-only';

// api-budget: linear-requests 30/hr - one shared factory band read every two minutes while an Ops screen is open
import { getAdminCapacity } from '@/lib/admin/capacity';
import { createWebLinearClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { NEEDS_TIM_DECISION_REQUEST_LABELS } from '@/lib/linear/needs-tim-labels.mjs';
import { getRedis } from '@/lib/redis';
import type { HudAccessMode } from '@/types/hud';
import {
  CAPTAIN_SNAPSHOT_SCHEMA,
  readCaptainSnapshot,
} from './captain-snapshot';
import type {
  CaptainReading,
  DesignProgress,
  FactoryPlan,
  FactoryReadings,
  WaitingOnTim,
} from './contract';

/** Holds the fixed captain snapshot comment. */
const CAPTAIN_ISSUE = 'JOV-17329';
/** Parent of all design work; its sub-issues are the progress count. */
const DESIGN_ISSUE = 'JOV-17949';

const STORE_KEY = 'ovie:factory-linear:v1';
const STORE_TTL_SECONDS = 24 * 60 * 60;
const REFRESH_AFTER_MS = 2 * 60_000;
const LINEAR_TIMEOUT_MS = 8_000;

const QUERY = `
  query OvieFactoryBand($captains: String!, $design: String!, $schema: String!, $labels: [String!]!) {
    captains: issue(id: $captains) {
      comments(first: 10, orderBy: updatedAt, filter: { body: { contains: $schema } }) {
        nodes { body }
      }
    }
    design: issue(id: $design) {
      children(first: 250) {
        nodes { state { type } }
        pageInfo { hasNextPage }
      }
    }
    waiting: issues(
      first: 50
      orderBy: updatedAt
      filter: {
        team: { key: { eq: "JOV" } }
        state: { type: { in: ["triage", "backlog", "unstarted", "started"] } }
        labels: { name: { in: $labels } }
      }
    ) {
      nodes { identifier title }
      pageInfo { hasNextPage }
    }
  }
`;

interface FactoryLinearPayload {
  readonly captains: {
    readonly comments: { readonly nodes: readonly { readonly body: string }[] };
  } | null;
  readonly design: {
    readonly children: {
      readonly nodes: readonly { readonly state: { readonly type: string } }[];
      readonly pageInfo: { readonly hasNextPage: boolean };
    };
  } | null;
  readonly waiting: {
    readonly nodes: readonly {
      readonly identifier: string;
      readonly title: string;
    }[];
    readonly pageInfo: { readonly hasNextPage: boolean };
  } | null;
}

export interface FactoryLinearRecord {
  readonly readAt: string;
  readonly captains: CaptainReading;
  readonly design: DesignProgress | null;
  readonly waiting: WaitingOnTim | null;
}

export interface FactoryLinearDeps {
  readonly configured: boolean;
  readonly redis: Pick<
    NonNullable<ReturnType<typeof getRedis>>,
    'get' | 'set'
  > | null;
  readonly query: () => Promise<FactoryLinearPayload>;
  readonly now: () => number;
}

function liveDeps(): FactoryLinearDeps {
  const apiKey = env.LINEAR_API_KEY;
  return {
    configured: Boolean(apiKey),
    redis: getRedis(),
    query: () =>
      createWebLinearClient({
        identity: apiKey ?? '',
        authorization: () => apiKey ?? '',
      }).graphql<FactoryLinearPayload>(
        QUERY,
        {
          captains: CAPTAIN_ISSUE,
          design: DESIGN_ISSUE,
          schema: CAPTAIN_SNAPSHOT_SCHEMA,
          labels: [...NEEDS_TIM_DECISION_REQUEST_LABELS],
        },
        { priority: 'poll', signal: AbortSignal.timeout(LINEAR_TIMEOUT_MS) }
      ),
    now: Date.now,
  };
}

function designProgress(
  design: FactoryLinearPayload['design']
): DesignProgress | null {
  if (!design || design.children.pageInfo.hasNextPage) return null;
  const counted = design.children.nodes.filter(
    ({ state }) => state.type !== 'canceled' && state.type !== 'duplicate'
  );
  return {
    done: counted.filter(({ state }) => state.type === 'completed').length,
    total: counted.length,
  };
}

function lastCaptainReadAt(record: FactoryLinearRecord | null): string | null {
  if (!record) return null;
  return record.captains.state === 'read'
    ? record.captains.readAt
    : record.captains.lastReadAt;
}

function toRecord(
  payload: FactoryLinearPayload,
  previous: FactoryLinearRecord | null,
  now: number
): FactoryLinearRecord {
  const { waiting } = payload;
  return {
    readAt: new Date(now).toISOString(),
    captains: readCaptainSnapshot(
      payload.captains?.comments.nodes.map(comment => comment.body) ?? [],
      now,
      lastCaptainReadAt(previous)
    ),
    design: designProgress(payload.design),
    waiting: waiting
      ? {
          count: waiting.nodes.length,
          more: waiting.pageInfo.hasNextPage,
          titles: waiting.nodes.map(({ identifier, title }) => ({
            identifier,
            title,
          })),
        }
      : null,
  };
}

let held: FactoryLinearRecord | null = null;
let attemptedAt = Number.NEGATIVE_INFINITY;
let inFlight: Promise<FactoryLinearRecord | null> | null = null;

export function resetFactoryLinearForTests(): void {
  held = null;
  attemptedAt = Number.NEGATIVE_INFINITY;
  inFlight = null;
}

function isCurrent(record: FactoryLinearRecord | null, now: number): boolean {
  return record !== null && now - Date.parse(record.readAt) < REFRESH_AFTER_MS;
}

async function refresh(
  deps: FactoryLinearDeps
): Promise<FactoryLinearRecord | null> {
  const stored = await deps.redis
    ?.get<FactoryLinearRecord>(STORE_KEY)
    .catch(() => null);
  if (
    stored?.readAt &&
    (!held || Date.parse(stored.readAt) > Date.parse(held.readAt))
  ) {
    held = stored;
  }
  if (isCurrent(held, deps.now())) return held;
  attemptedAt = deps.now();
  try {
    held = toRecord(await deps.query(), held, deps.now());
  } catch (error) {
    await captureError('Factory band Linear read failed', error, {
      route: 'hud/factory-band',
    });
    return held;
  }
  await deps.redis
    ?.set(STORE_KEY, held, { ex: STORE_TTL_SECONDS })
    .catch(() => null);
  return held;
}

/**
 * The last record Linear gave, read again at most every two minutes. A failed
 * read keeps the old record with its old time, so the screen shows its age.
 */
export async function getFactoryLinear(
  deps: FactoryLinearDeps = liveDeps()
): Promise<FactoryLinearRecord | null> {
  if (!deps.configured) return null;
  const now = deps.now();
  if (isCurrent(held, now) || now - attemptedAt < REFRESH_AFTER_MS) return held;
  inFlight ??= refresh(deps).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function factoryPlans(now: number): Promise<FactoryPlan[] | null> {
  const capacity = await getAdminCapacity(now).catch(async error => {
    await captureError('Factory band plan read failed', error, {
      route: 'hud/factory-band',
    });
    return null;
  });
  if (!capacity) return null;
  return capacity.view.providers.flatMap(provider => {
    const accounts = provider.accounts.filter(
      account => account.status === 'active' && account.quota
    );
    return accounts.flatMap((account, index) =>
      account.quota
        ? [
            {
              id: `${provider.id}:${account.id}`,
              label:
                accounts.length > 1
                  ? `${provider.label} ${index + 1}`
                  : provider.label,
              remainingPercent: account.quota.remainingPercent,
              resetsAt: account.quota.resetsAt,
              observedAt: account.quota.observedAt,
              fresh: account.quota.freshness === 'fresh',
            },
          ]
        : []
    );
  });
}

/** The kiosk link carries states and counts; titles and messages stay behind sign-in. */
function forKiosk(readings: FactoryReadings): FactoryReadings {
  const { captains, waiting } = readings;
  return {
    ...readings,
    captains:
      captains.state === 'read'
        ? {
            ...captains,
            captains: captains.captains.map(captain => ({
              ...captain,
              item: null,
              blocker: null,
            })),
          }
        : captains,
    waiting: waiting && { ...waiting, titles: null },
  };
}

export async function getFactoryReadings(
  mode: HudAccessMode,
  deps: FactoryLinearDeps = liveDeps()
): Promise<FactoryReadings> {
  const [linear, plans] = await Promise.all([
    getFactoryLinear(deps),
    factoryPlans(deps.now()),
  ]);
  const readings: FactoryReadings = {
    linearReadAt: linear?.readAt ?? null,
    captains: linear?.captains ?? {
      state: deps.configured ? 'unavailable' : 'not_configured',
      lastReadAt: null,
    },
    design: linear?.design ?? null,
    waiting: linear?.waiting ?? null,
    plans,
  };
  return mode === 'kiosk' ? forKiosk(readings) : readings;
}
