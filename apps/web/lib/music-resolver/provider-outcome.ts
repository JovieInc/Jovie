import 'server-only';

/**
 * Why a provider leg produced no data. A rate limit, an outage and a genuine
 * absence are three answers; collapsing them into `null` lets a rate-limit
 * storm look like "no such track".
 */
export type ProviderFailureStatus =
  | 'rate_limited'
  | 'upstream_error'
  | 'timeout'
  | 'aborted';

/** Per-provider state for one resolution; `skipped` means no leg was issued. */
export type ProviderStatus =
  | 'ok'
  | 'not_found'
  | ProviderFailureStatus
  | 'skipped';

export type ProviderOutcome<T> =
  | { readonly status: 'ok'; readonly value: T }
  | { readonly status: 'not_found' }
  /** No request was issued: the provider is not configured for this deploy. */
  | { readonly status: 'skipped' }
  | { readonly status: 'rate_limited'; readonly retryAfterMs: number | null }
  | { readonly status: 'upstream_error'; readonly httpStatus: number | null }
  | { readonly status: 'timeout' }
  | { readonly status: 'aborted' };

/** A provider asking us to wait longer than this is treated as a stop, not a nap. */
export const RETRY_AFTER_MAX_MS = 15 * 60_000;

/** Provider states that mean "we do not know", never "there is nothing". */
const DEGRADED: ReadonlySet<ProviderStatus> = new Set([
  'rate_limited',
  'upstream_error',
  'timeout',
]);

/** Worst state wins, so one failed leg is never masked by a successful one. */
const SEVERITY: Readonly<Record<ProviderStatus, number>> = {
  skipped: 0,
  ok: 1,
  not_found: 2,
  upstream_error: 3,
  timeout: 4,
  rate_limited: 5,
  aborted: 5,
};

export function providerValue<T>(outcome: ProviderOutcome<T>): T | null {
  return outcome.status === 'ok' ? outcome.value : null;
}

/** Only a positive answer or a verified absence may be replayed. */
export function isCacheable<T>(outcome: ProviderOutcome<T>): boolean {
  return outcome.status === 'ok' || outcome.status === 'not_found';
}

/** `Retry-After` is delta-seconds or an HTTP date; both are clamped. */
export function parseRetryAfter(
  value: string | null | undefined,
  nowMs: number
): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const clamp = (ms: number) =>
    Number.isFinite(ms) ? Math.min(Math.max(0, ms), RETRY_AFTER_MAX_MS) : null;
  if (/^\d+$/.test(trimmed)) return clamp(Number(trimmed) * 1000);
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? null : clamp(at - nowMs);
}

/** Classify an unsuccessful HTTP response; `null` when the body is readable. */
export function outcomeFromHttp(
  response: { readonly ok: boolean; readonly status: number },
  retryAfterHeader: string | null,
  nowMs: number
): ProviderOutcome<never> | null {
  if (response.ok) return null;
  const status = response.status;
  if (status === 404 || status === 410) return { status: 'not_found' };
  if (status === 429) {
    return {
      status: 'rate_limited',
      retryAfterMs: parseRetryAfter(retryAfterHeader, nowMs),
    };
  }
  return { status: 'upstream_error', httpStatus: status };
}

export function outcomeFromError(
  error: unknown,
  context: { readonly timedOut: boolean; readonly aborted: boolean }
): ProviderOutcome<never> {
  if (context.aborted) return { status: 'aborted' };
  if (context.timedOut) return { status: 'timeout' };
  const httpStatus =
    error && typeof error === 'object' && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : null;
  return {
    status: 'upstream_error',
    httpStatus: Number.isFinite(httpStatus) ? httpStatus : null,
  };
}

/** Deezer reports QUOTA (4) and SERVICE_BUSY (700) inside a 200 body. */
export function classifyDeezerError(
  payload: unknown
): ProviderOutcome<never> | null {
  const error =
    payload && typeof payload === 'object'
      ? (payload as { error?: { code?: unknown } }).error
      : undefined;
  if (!error) return null;
  if (error.code === 4) return { status: 'rate_limited', retryAfterMs: null };
  if (error.code === 700) return { status: 'upstream_error', httpStatus: null };
  return { status: 'not_found' };
}

/** Retry hint carried by a provider error object, when the client parsed one. */
export function retryAfterFromError(error: unknown): number | null {
  if (!error || typeof error !== 'object' || !('retryAfter' in error)) {
    return null;
  }
  const raw = (error as { retryAfter?: unknown }).retryAfter;
  const seconds = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(seconds * 1000, RETRY_AFTER_MAX_MS);
}

export interface ProviderHealth {
  record(provider: string, outcome: ProviderOutcome<unknown>): void;
  /** Every provider touched in this resolution, in first-seen order. */
  statuses(): Readonly<Record<string, ProviderStatus>>;
  degradedProviders(): readonly string[];
  degraded(): boolean;
}

/** One ledger per resolution: what each provider actually answered. */
export function createProviderHealth(): ProviderHealth {
  const observed = new Map<string, ProviderStatus>();

  const record = (provider: string, outcome: ProviderOutcome<unknown>) => {
    // A caller-cancelled leg says nothing about provider health.
    if (outcome.status === 'aborted') return;
    const incoming = outcome.status;
    const current = observed.get(provider);
    if (!current || SEVERITY[incoming] >= SEVERITY[current]) {
      observed.set(provider, incoming);
    }
  };

  const statuses = (): Readonly<Record<string, ProviderStatus>> =>
    Object.fromEntries(observed);

  const degradedProviders = (): readonly string[] =>
    [...observed].flatMap(([provider, status]) =>
      DEGRADED.has(status) ? [provider] : []
    );

  return {
    record,
    statuses,
    degradedProviders,
    degraded: () => degradedProviders().length > 0,
  };
}
