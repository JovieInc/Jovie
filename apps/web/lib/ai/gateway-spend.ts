import 'server-only';

import {
  createGateway,
  type GatewaySpendReportParams,
  type GatewaySpendReportResponse,
  type GatewaySpendReportRow,
} from '@ai-sdk/gateway';
import { callableSpec } from '@jovie/api-client';
import { eq } from 'drizzle-orm';
import { markCostsRefreshed } from '@/lib/admin/costs';
import { formatUsd } from '@/lib/admin/format';
import { isGatewayBannedModel } from '@/lib/constants/ai-models';
import { db } from '@/lib/db';
import { adminCosts } from '@/lib/db/schema/admin';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { getRedis } from '@/lib/redis';
import { usesPreviewLedger } from '@/lib/redis-store';

/** Alert when one UTC day of Gateway spend exceeds this (summer-config#107). */
export const AI_GATEWAY_DAILY_SPEND_ALERT_USD = 5;

const DEFAULT_AI_GATEWAY_DAILY_HARD_CAP_USD =
  callableSpec('ai-gateway').pricing?.dailyCapUsd ?? 25;

const DEFAULT_AI_GATEWAY_INFERENCE_RESERVE_USD =
  callableSpec('ai-gateway').pricing?.perCallUsd ?? 0.01;

const RESERVE_GATEWAY_SPEND_LUA = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local cap = tonumber(ARGV[1])
local price = tonumber(ARGV[2])
if current + price > cap then
  return {0, current}
end
local nextSpend = redis.call('INCRBYFLOAT', KEYS[1], price)
if tonumber(redis.call('TTL', KEYS[1])) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
end
return {1, nextSpend}
`;

export class GatewayDailyCapExceededError extends Error {
  readonly code = 'GATEWAY_DAILY_CAP_EXCEEDED';
  readonly status = 429;
  readonly spentUsd: number;
  readonly capUsd: number;
  readonly retryAfterSeconds: number;

  constructor(spentUsd: number, capUsd: number, retryAfterSeconds: number) {
    super(
      `AI Gateway daily hard cap ${formatUsd(capUsd)} reached (${formatUsd(spentUsd)} reserved)`
    );
    this.name = 'GatewayDailyCapExceededError';
    this.spentUsd = spentUsd;
    this.capUsd = capUsd;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isGatewayDailyCapExceededError(
  error: unknown
): error is GatewayDailyCapExceededError {
  return error instanceof GatewayDailyCapExceededError;
}

function parseGatewayDailyHardCapUsd(): number {
  const fromEnv = Number.parseFloat(env.AI_GATEWAY_DAILY_HARD_CAP_USD ?? '');
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
  return DEFAULT_AI_GATEWAY_DAILY_HARD_CAP_USD;
}

function isProductionRuntime(): boolean {
  return env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
}

function formatUtcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(now: Date): number {
  const nextDay = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1
  );
  return Math.max(1, Math.ceil((nextDay - now.getTime()) / 1000));
}

function gatewaySpendRedisKey(day: string): string {
  return `ai-gateway:daily-spend-usd:${day}`;
}

/**
 * Pre-call reservation against the shared UTC-day Gateway USD cap. Fails closed
 * in production when Redis is unavailable; dev/test skips when Redis is absent.
 */
export async function reserveGatewayInferenceSpend(
  priceUsd: number = DEFAULT_AI_GATEWAY_INFERENCE_RESERVE_USD,
  now = new Date()
): Promise<void> {
  const capUsd = parseGatewayDailyHardCapUsd();
  if (!(capUsd > 0) || !(priceUsd > 0)) return;

  if (usesPreviewLedger(env)) {
    const { addWithin } = await import('@/lib/preview-ledger.server');
    const ttl = secondsUntilNextUtcDay(now);
    const key = gatewaySpendRedisKey(formatUtcDay(now));
    if ((await addWithin(key, priceUsd, capUsd, ttl)) !== null) return;
    throw new GatewayDailyCapExceededError(capUsd, capUsd, ttl);
  }

  const redis = getRedis();
  if (!redis) {
    if (isProductionRuntime()) {
      throw new GatewayDailyCapExceededError(
        0,
        capUsd,
        secondsUntilNextUtcDay(now)
      );
    }
    return;
  }

  const day = formatUtcDay(now);
  const key = gatewaySpendRedisKey(day);
  const result = await redis.eval<[number, number, number], [number, number]>(
    RESERVE_GATEWAY_SPEND_LUA,
    [key],
    [capUsd, priceUsd, secondsUntilNextUtcDay(now)]
  );

  const [allowed, spentRaw] = result;
  const spentUsd = typeof spentRaw === 'number' ? spentRaw : Number(spentRaw);
  if (allowed === 1) return;

  throw new GatewayDailyCapExceededError(
    Number.isFinite(spentUsd) ? spentUsd : capUsd,
    capUsd,
    secondsUntilNextUtcDay(now)
  );
}

interface GatewayCapableModel {
  doGenerate: (options: never) => PromiseLike<unknown>;
  doStream: (options: never) => PromiseLike<unknown>;
}

/** Runs a priced UTC-day reservation immediately before Gateway inference. */
export function withGatewaySpendGuard<MODEL extends GatewayCapableModel>(
  model: MODEL
): MODEL {
  // Not a model object (e.g. a bare model id string): nothing to wrap.
  if (typeof model !== 'object' || model === null) return model;
  const wrapped = Object.create(model) as MODEL;
  for (const method of ['doGenerate', 'doStream'] as const) {
    Object.defineProperty(wrapped, method, {
      configurable: true,
      writable: true,
      enumerable: true,
      value: async (options: never) => {
        await reserveGatewayInferenceSpend();
        return model[method](options);
      },
    });
  }
  return wrapped;
}

/**
 * Alert when a model averages more prompt tokens per request than this.
 * The report's `inputTokens` excludes cached tokens, so prompt tokens are
 * `inputTokens + cachedInputTokens`.
 */
export const AI_GATEWAY_INPUT_TOKENS_PER_REQUEST_ALERT = 150_000;
/** The admin Costs row seeded in lib/admin/costs.ts. */
export const AI_GATEWAY_COST_LABEL = 'Vercel AI Gateway';

type SpendReporter = (
  params: GatewaySpendReportParams
) => Promise<GatewaySpendReportResponse>;

export interface GatewaySpendLine {
  readonly key: string;
  readonly costUsd: number;
  readonly requests: number;
  /** (input + cached) / requests; null when the report has no token counts. */
  readonly promptTokensPerRequest: number | null;
  /** cached / (input + cached); null when there were no prompt tokens. */
  readonly cacheShare: number | null;
}

export interface DailyGatewaySpend {
  readonly day: string;
  readonly totalUsd: number;
  readonly observed30dUsd: number;
  /** Share of the day's prompt tokens served from the provider cache. */
  readonly cacheShare: number | null;
  readonly byTag: readonly GatewaySpendLine[];
  readonly byModel: readonly GatewaySpendLine[];
  readonly alerts: readonly string[];
}

function promptTokens(row: GatewaySpendReportRow): number {
  return (row.inputTokens ?? 0) + (row.cachedInputTokens ?? 0);
}

function cacheShareOf(rows: readonly GatewaySpendReportRow[]): number | null {
  const prompt = rows.reduce((total, row) => total + promptTokens(row), 0);
  if (prompt === 0) return null;
  const cached = rows.reduce(
    (total, row) => total + (row.cachedInputTokens ?? 0),
    0
  );
  return cached / prompt;
}

function toLine(key: string, row: GatewaySpendReportRow): GatewaySpendLine {
  const requests = row.requestCount ?? 0;
  const prompt = promptTokens(row);
  return {
    key,
    costUsd: row.totalCost,
    requests,
    promptTokensPerRequest:
      requests > 0 && (row.inputTokens != null || row.cachedInputTokens != null)
        ? Math.round(prompt / requests)
        : null,
    cacheShare: cacheShareOf([row]),
  };
}

function sumCost(rows: readonly GatewaySpendReportRow[]): number {
  return rows.reduce((total, row) => total + row.totalCost, 0);
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultReporter(): SpendReporter {
  // Reporting goes straight to the Gateway, not the optional Helicone proxy.
  const apiKey = env.AI_GATEWAY_API_KEY?.trim();
  const provider = createGateway(apiKey ? { apiKey } : undefined);
  return params => provider.getSpendReport(params);
}

/**
 * Hourly Gateway spend rows for a UTC date range (company metrics sync, which
 * buckets the hours into Pacific days).
 */
export async function readGatewaySpendReport(
  range: { readonly startDate: string; readonly endDate: string },
  report: SpendReporter = defaultReporter()
): Promise<readonly GatewaySpendReportRow[]> {
  const response = await report({
    ...range,
    groupBy: 'day',
    datePart: 'hour',
  });
  return response.results;
}

/**
 * Reads the previous UTC day's Gateway spend by tag and by model, plus the
 * trailing 30-day total. Tag rows overlap (one request carries several tags),
 * so the daily total comes from the model grouping.
 */
export async function getDailyGatewaySpend(
  now = new Date(),
  report: SpendReporter = defaultReporter()
): Promise<DailyGatewaySpend> {
  const day = isoDay(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const monthStart = isoDay(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));

  const [tagReport, modelReport, monthReport] = await Promise.all([
    report({ startDate: day, endDate: day, groupBy: 'tag' }),
    report({ startDate: day, endDate: day, groupBy: 'model' }),
    report({ startDate: monthStart, endDate: day, groupBy: 'model' }),
  ]);

  const byTag = tagReport.results
    .map(row => toLine(row.tag ?? 'untagged', row))
    .sort((a, b) => b.costUsd - a.costUsd);
  const byModel = modelReport.results
    .map(row => toLine(row.model ?? 'unknown', row))
    .sort((a, b) => b.costUsd - a.costUsd);
  const totalUsd = sumCost(modelReport.results);

  const alerts: string[] = [];
  const hardCapUsd = parseGatewayDailyHardCapUsd();
  if (totalUsd > hardCapUsd) {
    alerts.push(
      `AI Gateway spend ${formatUsd(totalUsd)} on ${day} exceeds hard cap ${formatUsd(hardCapUsd)}/day`
    );
  }
  if (totalUsd > AI_GATEWAY_DAILY_SPEND_ALERT_USD) {
    alerts.push(
      `AI Gateway spend ${formatUsd(totalUsd)} on ${day} exceeds ${formatUsd(AI_GATEWAY_DAILY_SPEND_ALERT_USD)}/day`
    );
  }
  for (const line of byModel) {
    // JOV-7119: OpenAI/Anthropic are banned on the gateway — any spend line is
    // a policy violation and must alert regardless of amount.
    if (isGatewayBannedModel(line.key)) {
      alerts.push(
        `banned gateway model ${line.key} billed ${formatUsd(line.costUsd)} across ${line.requests} requests on ${day}`
      );
    }
    if (
      line.promptTokensPerRequest != null &&
      line.promptTokensPerRequest > AI_GATEWAY_INPUT_TOKENS_PER_REQUEST_ALERT
    ) {
      alerts.push(
        `${line.key} averaged ${line.promptTokensPerRequest} prompt tokens/request on ${day}`
      );
    }
  }

  return {
    day,
    totalUsd,
    observed30dUsd: sumCost(monthReport.results),
    cacheShare: cacheShareOf(modelReport.results),
    byTag,
    byModel,
    alerts,
  };
}

export function formatGatewaySpendNotes(spend: DailyGatewaySpend): string {
  const top = spend.byTag
    .filter(line => line.key.startsWith('feature:'))
    .slice(0, 5)
    .map(
      line => `${line.key.slice('feature:'.length)} ${formatUsd(line.costUsd)}`
    )
    .join(', ');
  const cache =
    spend.cacheShare == null
      ? ''
      : ` Cache ${Math.round(spend.cacheShare * 100)}% of prompt tokens.`;
  return `Auto: ${spend.day} ${formatUsd(spend.totalUsd)}${top ? ` (${top})` : ''}.${cache} Alert over ${formatUsd(AI_GATEWAY_DAILY_SPEND_ALERT_USD)}/day.`;
}

/**
 * Daily cron sub-job: records Gateway spend on the admin Costs row and raises
 * a Sentry alert when a threshold is crossed.
 */
export async function recordDailyGatewaySpend(
  now = new Date(),
  report?: SpendReporter
): Promise<DailyGatewaySpend> {
  const spend = await getDailyGatewaySpend(now, report);

  await db
    .update(adminCosts)
    .set({
      observed30dUsd: spend.observed30dUsd.toFixed(2),
      notes: formatGatewaySpendNotes(spend),
      updatedAt: now,
    })
    .where(eq(adminCosts.label, AI_GATEWAY_COST_LABEL));
  await markCostsRefreshed(now);

  if (spend.alerts.length > 0) {
    await captureError(
      'AI Gateway daily spend alert',
      new Error(spend.alerts.join('; ')),
      {
        route: '/api/cron/daily-maintenance',
        subjob: 'aiGatewaySpend',
        alert: 'ai_gateway_daily_spend',
        day: spend.day,
        totalUsd: spend.totalUsd,
        topTags: spend.byTag.slice(0, 5),
      },
      'warning'
    );
  }

  return spend;
}
