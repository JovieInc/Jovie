// read-only preflight gate: one Capy balance probe per existing factory delegation tick;
// fail-loud factory failure + Linear incident only; does not schedule, dispatch, or control merges.
// api-budget: capy-api 4/hr - one usage/balance probe per tick (live or dry-run)
// Pre-delegation Capy cloud credit fence (P1a).
import type { LinearClient } from '../../packages/api-client/linear.ts';
import {
  buildCapyCreditStallFailure,
  emitCapyCreditStallFailure,
} from '../lib/factory-failure-emit.mjs';
import { fileOrComment } from './linear-incident.mts';

export const CAPY_API_BASE = 'https://api.capy.ai/api/v1';
export const CREDIT_INCIDENT_KEY = 'ovie-factory:capy-cloud-credits-exhausted';
export const CREDIT_INCIDENT_TITLE =
  'Ovie dispatch: Capy org cloud credits exhausted';

export type UsageBalance = {
  unlimited: boolean;
  remainingDollars: number | null;
  grantedDollars: number | null;
  included: {
    feature: string;
    granted: number;
    remaining: number;
  }[];
};

export type CreditProbe =
  | { state: 'unchecked'; reason: 'missing_api_key' }
  | { state: 'ok'; reason: string }
  | { state: 'exhausted'; reason: string }
  | { state: 'probe_failed'; reason: string; status?: number };

export type CreditGate = {
  blockDelegation: boolean;
  probe: CreditProbe;
  warn?: string;
};

const TIMEOUT_MS = 15_000;

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    typeof value === 'string' &&
    value.trim() &&
    Number.isFinite(Number(value))
  )
    return Number(value);
  return null;
}

export function parseUsageBalance(body: unknown): UsageBalance {
  const row = body as UsageBalance;
  return {
    unlimited: Boolean(row?.unlimited),
    remainingDollars: asNumber(row?.remainingDollars),
    grantedDollars: asNumber(row?.grantedDollars),
    included: Array.isArray(row?.included)
      ? row.included.map(entry => ({
          feature: String(entry.feature ?? ''),
          granted: asNumber(entry.granted) ?? 0,
          remaining: asNumber(entry.remaining) ?? 0,
        }))
      : [],
  };
}

/** Spendable org cloud pool is out when balance says so or included machine minutes are gone. */
export function cloudCreditsExhausted(balance: UsageBalance): boolean {
  if (balance.unlimited) return false;
  const remaining = balance.remainingDollars;
  const granted = balance.grantedDollars;
  if (granted != null && granted > 0 && remaining != null && remaining <= 0)
    return true;
  if (granted != null && granted > 0 && remaining != null && remaining < 0)
    return true;
  const machine = balance.included.find(i => i.feature === 'machine_minutes');
  if (!machine || machine.granted <= 0 || machine.remaining > 0) return false;
  if (granted == null && remaining == null) return true;
  if (granted != null && granted > 0 && (remaining == null || remaining <= 0))
    return true;
  return false;
}

export function evaluateCreditProbe(input: {
  status: number;
  body: unknown;
}): CreditProbe {
  if (input.status === 402)
    return {
      state: 'exhausted',
      reason: 'Capy usage balance returned HTTP 402 (payment required)',
    };
  if (input.status < 200 || input.status >= 300)
    return {
      state: 'probe_failed',
      reason: `Capy usage balance probe failed with HTTP ${input.status}`,
      status: input.status,
    };
  const balance = parseUsageBalance(input.body);
  if (cloudCreditsExhausted(balance)) {
    const machine = balance.included.find(i => i.feature === 'machine_minutes');
    const detail =
      balance.remainingDollars != null
        ? `remainingDollars=${balance.remainingDollars}`
        : machine
          ? `machine_minutes remaining=${machine.remaining}/${machine.granted}`
          : 'included cloud usage exhausted';
    return {
      state: 'exhausted',
      reason: `Capy org cannot run cloud machines (${detail})`,
    };
  }
  return { state: 'ok', reason: 'Capy org cloud credit probe succeeded' };
}

export async function probeCapyCloudCredits(options: {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}): Promise<CreditProbe> {
  const key = options.apiKey?.trim();
  if (!key) return { state: 'unchecked', reason: 'missing_api_key' };
  const base = options.baseUrl ?? CAPY_API_BASE;
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${base}/usage/balance`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return evaluateCreditProbe({ status: response.status, body });
  } catch (error) {
    return {
      state: 'probe_failed',
      reason: `Capy usage balance probe error: ${error instanceof Error ? error.message : 'unknown'}`,
    };
  }
}

export function creditGateFromProbe(probe: CreditProbe): CreditGate {
  if (probe.state === 'unchecked') {
    return {
      blockDelegation: false,
      probe,
      warn: 'CAPY_API_KEY is unset; the factory delegation tick cannot preflight cloud credits (delegation continues).',
    };
  }
  if (probe.state === 'exhausted') {
    return { blockDelegation: true, probe };
  }
  if (probe.state === 'probe_failed') {
    return {
      blockDelegation: false,
      probe,
      warn: `${probe.reason}; delegation continues while the probe is unhealthy.`,
    };
  }
  return { blockDelegation: false, probe };
}

export async function assessCapyCloudCredits(options?: {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}): Promise<CreditGate> {
  return creditGateFromProbe(
    await probeCapyCloudCredits({
      apiKey: options?.apiKey ?? process.env.CAPY_API_KEY,
      fetchImpl: options?.fetchImpl,
      baseUrl: options?.baseUrl,
    })
  );
}

export function actionRunUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID)
    return `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  return `https://github.com/JovieInc/Jovie/actions/workflows/ovie-${'dispatch'}.yml`;
}

export async function reportCapyCreditStall(options: {
  probe: CreditProbe;
  runUrl: string;
  linear?: LinearClient;
  pausedThreadCount?: number;
  emit?: typeof emitCapyCreditStallFailure;
  fileIncident?: typeof fileOrComment;
  env?: NodeJS.ProcessEnv;
  apiKey?: string;
}): Promise<{
  factory: Awaited<ReturnType<typeof emitCapyCreditStallFailure>>;
  incident?: { identifier: string };
}> {
  const detail = [
    options.probe.reason,
    options.pausedThreadCount != null
      ? `pausedCreditThreads=${options.pausedThreadCount}`
      : null,
    'Resume in Capy Settings → Org → Usage/Billing or route work to a paired device; the factory delegation tick skips Linear delegate while cloud credits are exhausted.',
  ]
    .filter(Boolean)
    .join('\n');
  const factory = await (options.emit ?? emitCapyCreditStallFailure)(
    buildCapyCreditStallFailure({
      link: options.runUrl,
      detail,
      source:
        options.probe.state === 'probe_failed'
          ? 'ovie-factory:capy-credit-probe-failed'
          : 'ovie-factory:capy-cloud-credits',
    }),
    {
      env: options.env,
      apiKey: options.apiKey ?? options.env?.LINEAR_API_KEY,
    }
  );
  let incident: { identifier: string } | undefined;
  const client = options.linear;
  if (client && options.probe.state !== 'probe_failed') {
    const filed = await (options.fileIncident ?? fileOrComment)(client, {
      title: CREDIT_INCIDENT_TITLE,
      body: `${detail}\n\nRun: ${options.runUrl}`,
      priority: 1,
      idempotencyKey: CREDIT_INCIDENT_KEY,
    });
    incident = { identifier: filed.identifier };
  }
  return { factory, incident };
}

/** Thread is paused waiting for billing (Linear integration cloud credit stall). */
export function creditPauseFailure(
  thread: {
    ask?: { kind?: string; text?: string | null } | null;
    failure?: { code?: string; message?: string } | null;
  } | null
): { code: string; message: string } | null {
  if (!thread) return null;
  if (thread.failure?.code || thread.failure?.message) {
    const code = thread.failure.code ?? '';
    const message = thread.failure.message ?? '';
    if (
      /\b402\b|payment required|out of credits|billing\.outofcredits/i.test(
        `${code} ${message}`
      )
    )
      return { code, message };
  }
  if (thread.ask?.kind === 'credits') {
    return {
      code: 'Billing.OutOfCredits',
      message:
        thread.ask.text?.trim() ||
        'Add credits or pick a plan to resume cloud machine threads',
    };
  }
  return null;
}

export function countCreditPausedThreads(
  threads: {
    failure?: { code?: string; message?: string } | null;
    ask?: { kind?: string; text?: string | null } | null;
    status?: string;
  }[]
): number {
  return threads.filter(t => creditPauseFailure(t) !== null).length;
}
