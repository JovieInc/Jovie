/**
 * Modeled monthly infra cost at a target volume (harness spec §6.2–§6.3).
 *
 * Providers are free; the bill is Vercel invocations, Active CPU, provisioned
 * memory, Neon compute and Upstash commands. The measured inputs are provider
 * calls per resolve (from replay) and the fixed assumptions below, which are
 * published list prices, not estimates of our own usage.
 */

export interface CostParameters {
  readonly vercelPlanMonthlyUsd: number;
  readonly invocationsIncluded: number;
  readonly invocationUsdPerMillion: number;
  readonly activeCpuUsdPerHour: number;
  readonly memoryUsdPerGbHour: number;
  readonly neonUsdPerCuHour: number;
  readonly redisUsdPer100k: number;
}

/** List prices captured in the harness spec (§6.1). */
export const DEFAULT_COST_PARAMETERS: CostParameters = {
  vercelPlanMonthlyUsd: 20,
  invocationsIncluded: 1_000_000,
  invocationUsdPerMillion: 0.6,
  activeCpuUsdPerHour: 0.128,
  memoryUsdPerGbHour: 0.0106,
  neonUsdPerCuHour: 0.106,
  redisUsdPer100k: 0.2,
};

export interface WorkloadAssumptions {
  readonly invocationsPerResolve: number;
  readonly activeCpuSecondsPerResolve: number;
  readonly provisionedGb: number;
  readonly provisionedSeconds: number;
  readonly neonCuHoursPerResolve: number;
  readonly redisCommandsPerResolve: number;
}

export const DEFAULT_WORKLOAD: WorkloadAssumptions = {
  invocationsPerResolve: 1.08,
  activeCpuSecondsPerResolve: 0.3,
  provisionedGb: 1,
  provisionedSeconds: 2,
  // 15 ms of Neon compute at 2 CU: 0.03 CU-seconds, expressed in CU-hours.
  neonCuHoursPerResolve: (15 / 3_600_000) * 2,
  redisCommandsPerResolve: 4.5,
};

export interface MonthlyCostBreakdown {
  readonly resolvesPerMonth: number;
  readonly providerUsd: number;
  readonly vercelPlanUsd: number;
  readonly invocationsUsd: number;
  readonly activeCpuUsd: number;
  readonly memoryUsd: number;
  readonly neonUsd: number;
  readonly redisUsd: number;
  readonly totalUsd: number;
  readonly perResolveUsd: number;
}

export function modelMonthlyCost(input: {
  readonly resolvesPerMonth: number;
  readonly workload?: WorkloadAssumptions;
  readonly parameters?: CostParameters;
}): MonthlyCostBreakdown {
  const parameters = input.parameters ?? DEFAULT_COST_PARAMETERS;
  const workload = input.workload ?? DEFAULT_WORKLOAD;
  const resolves = Math.max(1, input.resolvesPerMonth);
  const invocations = resolves * workload.invocationsPerResolve;
  const billableInvocations = Math.max(
    0,
    invocations - parameters.invocationsIncluded
  );
  const invocationsUsd =
    (billableInvocations / 1_000_000) * parameters.invocationUsdPerMillion;
  const activeCpuUsd =
    ((resolves * workload.activeCpuSecondsPerResolve) / 3_600) *
    parameters.activeCpuUsdPerHour;
  const memoryUsd =
    ((resolves * workload.provisionedGb * workload.provisionedSeconds) /
      3_600) *
    parameters.memoryUsdPerGbHour;
  const neonUsd =
    resolves * workload.neonCuHoursPerResolve * parameters.neonUsdPerCuHour;
  const redisUsd =
    ((resolves * workload.redisCommandsPerResolve) / 100_000) *
    parameters.redisUsdPer100k;
  const totalUsd =
    parameters.vercelPlanMonthlyUsd +
    invocationsUsd +
    activeCpuUsd +
    memoryUsd +
    neonUsd +
    redisUsd;
  return {
    resolvesPerMonth: resolves,
    providerUsd: 0,
    vercelPlanUsd: parameters.vercelPlanMonthlyUsd,
    invocationsUsd,
    activeCpuUsd,
    memoryUsd,
    neonUsd,
    redisUsd,
    totalUsd,
    perResolveUsd: totalUsd / resolves,
  };
}

/** Published monthly request allowances, where a free tier is documented. */
export const PROVIDER_MONTHLY_ALLOWANCE: Readonly<Record<string, number>> = {
  apple: 900_000,
  musicbrainz: 6_480_000,
  deezer: 28_800_000,
};
