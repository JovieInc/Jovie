import { z } from 'zod';
import { type CapacityHorizon, capacityHorizonSchema } from './capacity';
import {
  DELIVERY_MERGE_REPOS,
  type DeliveryLanes,
  type DeliverySummary,
  emptyDeliverySummary,
  LANE_BRANCH_PREFIXES,
  OBSERVATION_STATES,
  OPERATIONAL_TASK_SYNC_STATES,
  OPERATIONAL_TASK_WORKFLOW_STATES,
  SHIPPING_SOURCE_IDS,
  SHIPPING_STATE_SCHEMA,
} from './contract';

const countMeasurementSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('not-measured'), value: z.null() }),
  z.object({ state: z.literal('measured-zero'), value: z.literal(0) }),
  z.object({
    state: z.literal('measured-nonzero'),
    value: z.number().finite().positive(),
  }),
]);

const booleanMeasurementSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('not-measured'), value: z.null() }),
  z.object({ state: z.literal('measured'), value: z.boolean() }),
]);

const durationMeasurementSchema = countMeasurementSchema;
const NOT_MEASURED_COUNT_VALUE = {
  state: 'not-measured',
  value: null,
} as const;
const NOT_MEASURED_DURATIONS = {
  queueWaitMs: NOT_MEASURED_COUNT_VALUE,
  runDurationMs: NOT_MEASURED_COUNT_VALUE,
} as const;
const observationStateSchema = z.enum(OBSERVATION_STATES);
const sourceIdSchema = z.enum(SHIPPING_SOURCE_IDS);
const operationalTaskWorkflowStateSchema = z.enum(
  OPERATIONAL_TASK_WORKFLOW_STATES
);
const operationalTaskSyncStateSchema = z.enum(OPERATIONAL_TASK_SYNC_STATES);
const operationalTaskIdSchema = z.string().regex(/^linear:[A-Z]+-\d+$/);

const operationalTaskSchema = z.object({
  id: operationalTaskIdSchema,
  linearIdentifier: z.string().regex(/^[A-Z]+-\d+$/),
  linearUrl: z.string().url().startsWith('https://linear.app/').nullable(),
  title: z.string().min(1).max(180),
  workflowState: operationalTaskWorkflowStateSchema,
  priority: z.enum(['urgent', 'high', 'medium', 'low', 'none']),
  attempt: z.number().int().nonnegative().nullable(),
  retryAt: z.string().nullable(),
  sourceRevision: z.string().max(128).nullable(),
  updatedAt: z.string().nullable(),
  pullRequest: z
    .object({
      number: z.number().int().positive(),
      url: z.string().url().startsWith('https://').nullable(),
      branch: z.string().max(160).nullable(),
      // A lane added on the server before this client ships reads as no
      // owner; it must never reject the projection (2026-10-31: glm/grok PRs
      // failed this enum and blanked Home's In Flight and Done Today).
      agent: z.enum(LANE_BRANCH_PREFIXES).nullable().catch(null),
      isDraft: z.boolean(),
      checks: z.object({
        rollup: z.enum(['success', 'failure', 'pending', 'unknown']),
        failing: z.array(z.string().max(120)).max(20),
      }),
      queuePosition: z.number().int().positive().nullable(),
      queueState: z.string().max(32).nullable(),
      createdAt: z.string().nullable(),
    })
    .nullable()
    .optional(),
});

const operationalTaskDeltaSchema = z.object({
  taskId: operationalTaskIdSchema,
  kind: z.enum(['added', 'updated', 'removed']),
  fromState: operationalTaskWorkflowStateSchema.nullable(),
  toState: operationalTaskWorkflowStateSchema.nullable(),
  sequence: z.number().int().nonnegative(),
});

/**
 * Keep the items that parse and drop the rest. One malformed task must cost
 * one row, not the whole projection: a strict array turned a single unknown
 * field value into "Shipping data could not load" for every Home panel.
 */
function validItems<T>(schema: z.ZodType<T>) {
  return (items: readonly unknown[]): T[] =>
    items.flatMap(item => {
      const parsed = schema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
}

const operationalTaskFeedSchema = z.object({
  canonicalSource: z.literal('linear'),
  cacheMode: z.literal('local-reconciled'),
  syncState: operationalTaskSyncStateSchema,
  sourceId: z.literal('lane-pull-requests'),
  observedAt: z.string().nullable(),
  lastSyncedAt: z.string().nullable(),
  freshnessDeadline: z.string().nullable(),
  tasks: z.array(z.unknown()).transform(validItems(operationalTaskSchema)),
  deltas: z
    .array(z.unknown())
    .transform(validItems(operationalTaskDeltaSchema)),
});

const sourceObservationSchema = z.object({
  sourceId: sourceIdSchema,
  state: observationStateSchema,
  sourceTimestamp: z.string().nullable(),
  observationTimestamp: z.string(),
  freshnessDeadline: z.string(),
  sourceRevision: z.string().max(128).nullable(),
  lastError: z
    .object({
      at: z.string(),
      code: z.string().max(64),
      message: z.string().max(240),
    })
    .nullable(),
  correlation: z.object({
    workId: z.string().max(128).nullable(),
    leaseId: z.string().max(128).nullable(),
    prNumber: z.number().int().positive().nullable(),
    ciRunId: z.string().max(128).nullable(),
    deploymentId: z.string().max(128).nullable(),
    buildId: z.string().max(128).nullable(),
    sha: z
      .string()
      .regex(/^[0-9a-f]{40}$/i)
      .nullable(),
  }),
  counts: z.object({
    running: countMeasurementSchema,
    retrying: countMeasurementSchema,
    blocked: countMeasurementSchema,
    terminalFailures: countMeasurementSchema
      .optional()
      .default(NOT_MEASURED_COUNT_VALUE),
    queued: countMeasurementSchema,
    openPullRequests: countMeasurementSchema
      .optional()
      .default(NOT_MEASURED_COUNT_VALUE),
    capacityAvailable: countMeasurementSchema,
  }),
  durations: z
    .object({
      queueWaitMs: durationMeasurementSchema,
      runDurationMs: durationMeasurementSchema,
    })
    .optional()
    .default(NOT_MEASURED_DURATIONS),
});

export function parseCapacityHorizon(value: unknown): CapacityHorizon | null {
  const parsed = capacityHorizonSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const nullableCount = z.number().int().nonnegative().nullable();

const deliveryLanesSchema = z.object({
  running: countMeasurementSchema,
  slots: countMeasurementSchema,
  idle: countMeasurementSchema,
  pool: countMeasurementSchema,
  lastLandingAgeSeconds: countMeasurementSchema,
  diskFreePct: z.number().finite().nullable(),
  lanes: z.array(
    z.object({
      name: z.string().min(1).max(64),
      running: z.number().int().nonnegative(),
      slots: z.number().int().nonnegative(),
    })
  ),
  alerts: z.array(z.string().max(160)),
  heldByReason: z.record(z.string(), z.number().int().nonnegative()),
  failedByReason: z.record(z.string(), z.number().int().nonnegative()),
  capacity: capacityHorizonSchema.nullable().optional().default(null),
  deployHealth: z
    .object({
      observedAt: z.string().nullable(),
      healthy: z.boolean(),
      repos: z
        .array(
          z.object({
            repo: z.string().min(1).max(96),
            status: z.enum(['ok', 'failing', 'unknown']),
            failedStreak: z.number().int().nonnegative(),
            behindMain: z.number().int().nonnegative().nullable(),
            oldestUnshippedAgeSeconds: z
              .number()
              .int()
              .nonnegative()
              .nullable(),
            lastSuccessAt: z.string().nullable(),
          })
        )
        .max(8),
      lag: z
        .array(
          z.object({
            repo: z.string().min(1).max(96),
            p50Min: z.number().nonnegative().nullable(),
            p95Min: z.number().nonnegative().nullable(),
            samples: z.number().int().nonnegative(),
            targetP50Min: z.number().nonnegative().nullable(),
            targetP95Min: z.number().nonnegative().nullable(),
          })
        )
        .max(8)
        .optional()
        .default([]),
    })
    .nullable()
    .optional()
    .default(null),
  stageSummary: z
    .object({
      at: z.string(),
      stagesTotal: z.number().int().nonnegative().nullable(),
      stagesWithData: z.number().int().nonnegative().nullable(),
      liveTotal: z.number().int().nonnegative().nullable().optional(),
      liveWithData: z.number().int().nonnegative().nullable().optional(),
      collectionStatus: z
        .enum(['complete', 'partial', 'failed', 'core-only'])
        .nullable()
        .optional(),
      regressions: z.array(z.string().max(120)).max(10),
      slowestP95: z
        .array(
          z.object({
            stage: z.string().min(1).max(96),
            p50: z.number().finite().nonnegative().nullable(),
            p95: z.number().finite().nonnegative().nullable(),
            n: z.number().int().nonnegative(),
          })
        )
        .max(10),
      endToEnd7d: z
        .array(
          z.object({
            pipeline: z.string().min(1).max(96),
            p50: z.number().finite().nonnegative().nullable(),
            p95: z.number().finite().nonnegative().nullable(),
            n: z.number().int().nonnegative(),
            regressed: z.boolean(),
          })
        )
        .max(8)
        .optional()
        .default([]),
    })
    .nullable()
    .optional()
    .default(null),
  flow: z
    .object({
      openPrs: nullableCount,
      redPrs: nullableCount,
      dirtyPrs: nullableCount,
      cleanNotQueued: nullableCount,
      exhaustedPrs: nullableCount,
      mergesPerHour: z.number().finite().nonnegative().nullable(),
      queueEjectionRate: z.number().finite().min(0).max(1).nullable(),
      queueWaitP95Seconds: z.number().finite().nonnegative().nullable(),
      productionLagP95Seconds: z.number().finite().nonnegative().nullable(),
      eligiblePool: nullableCount,
      candidatePool: nullableCount,
      ownerless: nullableCount,
      regressions: z.array(z.string().max(120)).max(10),
      at: z.string().nullable(),
    })
    .nullable()
    .optional()
    .default(null),
  publishedAt: z.string().nullable(),
  stale: z.boolean(),
});

const deliveryMergesSchema = z.object({
  since: z.string().nullable(),
  today: countMeasurementSchema,
  byRepo: z.object(
    Object.fromEntries(
      DELIVERY_MERGE_REPOS.map(repo => [repo, countMeasurementSchema])
    ) as Record<
      (typeof DELIVERY_MERGE_REPOS)[number],
      typeof countMeasurementSchema
    >
  ),
  last7Days: countMeasurementSchema,
  prior7Days: countMeasurementSchema,
  mergesPerDay7d: z.number().nonnegative().nullable().optional(),
  wowGrowth: z.number().min(-1).nullable().optional(),
  recent: z
    .array(
      z.object({
        repo: z.string().min(1).max(100),
        number: z.number().int().positive(),
        title: z.string().min(1).max(200),
        url: z.string().url().startsWith('https://github.com/'),
        mergedAt: z.string(),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

const deliveryProductionSchema = z.object({
  sha: z
    .string()
    .regex(/^[0-9a-f]{40}$/i)
    .nullable(),
  version: z.string().max(32).nullable(),
  deployedAt: z.string().nullable(),
  behindMain: countMeasurementSchema,
});

const deliveryCertifiedHeadSchema = z.object({
  sha: z
    .string()
    .regex(/^[0-9a-f]{40}$/i)
    .nullable(),
  certifiedAt: z.string().nullable(),
});

const deliveryStagingSchema = deliveryProductionSchema;

const deliverySummerSchema = z.object({
  availability: z.enum(['up', 'down', 'degraded']).nullable(),
});

/**
 * Parse the delivery summary one block at a time. A malformed block reads as
 * not-measured; it never discards the blocks that did parse.
 */
export function parseDeliverySummary(value: unknown): DeliverySummary {
  const empty = emptyDeliverySummary();
  const record =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const block = <T>(schema: z.ZodType<T>, raw: unknown, fallback: T): T => {
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : fallback;
  };
  const parseDeliveryLanes = (raw: unknown): DeliveryLanes => {
    const parsed = deliveryLanesSchema.safeParse(raw);
    return parsed.success ? (parsed.data as DeliveryLanes) : empty.lanes;
  };
  return {
    lanes: parseDeliveryLanes(record.lanes),
    merges: block(deliveryMergesSchema, record.merges, empty.merges),
    mergeQueueDepth: block(
      countMeasurementSchema,
      record.mergeQueueDepth,
      empty.mergeQueueDepth
    ),
    inFlight: block(countMeasurementSchema, record.inFlight, empty.inFlight),
    certifiedHead: block(
      deliveryCertifiedHeadSchema,
      record.certifiedHead,
      empty.certifiedHead
    ),
    production: block(
      deliveryProductionSchema,
      record.production,
      empty.production
    ),
    staging: block(deliveryStagingSchema, record.staging, empty.staging),
    summer: block(deliverySummerSchema, record.summer, empty.summer),
  };
}

const sourceMapShape = Object.fromEntries(
  SHIPPING_SOURCE_IDS.map(sourceId => [sourceId, sourceObservationSchema])
) as Record<
  (typeof SHIPPING_SOURCE_IDS)[number],
  typeof sourceObservationSchema
>;

export const shippingCockpitProjectionSchema = z.object({
  schema: z.literal(SHIPPING_STATE_SCHEMA),
  state: observationStateSchema,
  observationTimestamp: z.string(),
  freshnessDeadline: z.string(),
  latencyMs: z.number().finite().nonnegative(),
  meanings: z.object({
    ciGreen: booleanMeasurementSchema,
    productionVerified: booleanMeasurementSchema,
    exactLiveBuild: booleanMeasurementSchema,
  }),
  retrying: countMeasurementSchema,
  terminalFailures: countMeasurementSchema,
  capacityAvailable: countMeasurementSchema,
  operationalTasks: operationalTaskFeedSchema,
  delivery: z.unknown().optional().transform(parseDeliverySummary),
  sources: z.object(sourceMapShape),
});

export type ShippingCockpitProjection = z.infer<
  typeof shippingCockpitProjectionSchema
>;

/**
 * Where a projection first fails the client contract ("operationalTasks.
 * feedState: Invalid option"), or null when it parses. Home reports this to
 * Sentry so producer/consumer drift alerts instead of blanking panels.
 */
export function shippingCockpitProjectionIssue(value: unknown): string | null {
  const parsed = shippingCockpitProjectionSchema.safeParse(value);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  if (!issue) return 'unknown';
  return `${issue.path.join('.') || '(root)'}: ${issue.message}`.slice(0, 200);
}

export function parseShippingCockpitProjection(
  value: unknown
): ShippingCockpitProjection | null {
  const parsed = shippingCockpitProjectionSchema.safeParse(value);
  if (!parsed.success) return null;
  for (const sourceId of SHIPPING_SOURCE_IDS) {
    if (parsed.data.sources[sourceId].sourceId !== sourceId) return null;
  }
  return parsed.data;
}
