/**
 * Fleet run ledger client (JOV-17527). Dependency-free so lanes, PR swarm,
 * captain watchdog, goal loops, GitHub workflows and Summer can all call it.
 * The Python twin is scripts/lib/fleet_run_ledger.py; the server contract is
 * apps/web/lib/fleet-ledger/contract.ts.
 *
 * Auth, first match wins:
 * - FLEET_LEDGER_TOKEN (hosts without OIDC);
 * - GitHub Actions OIDC (job needs `permissions: id-token: write`).
 *
 * Writes retry transient failures with the same eventKey (the server
 * deduplicates), then throw FleetLedgerError. Nothing is swallowed: a caller
 * that must not fail on the ledger catches and reports it explicitly.
 */

export const FLEET_LEDGER_SCHEMA = 'jovie.fleet-run/v1';
export const FLEET_LEDGER_GITHUB_AUDIENCE = 'jovie-fleet-ledger';
export const DEFAULT_FLEET_LEDGER_URL = 'https://jov.ie';
const PATH = '/api/internal/ovie/fleet/runs';
const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;

export class FleetLedgerError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message);
    this.name = 'FleetLedgerError';
    this.status = status;
    this.code = code;
  }
}

async function githubOidcToken(env, fetchImpl) {
  const url = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const bearer = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !bearer) return null;
  const target = new URL(url);
  target.searchParams.set('audience', FLEET_LEDGER_GITHUB_AUDIENCE);
  const response = await fetchImpl(target, {
    headers: { authorization: `Bearer ${bearer}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok)
    throw new FleetLedgerError(
      `GitHub OIDC token request failed (${response.status})`
    );
  const body = await response.json();
  return typeof body.value === 'string' ? body.value : null;
}

export async function resolveFleetLedgerToken({
  env = process.env,
  fetchImpl = fetch,
} = {}) {
  if (env.FLEET_LEDGER_TOKEN) return env.FLEET_LEDGER_TOKEN;
  const token = await githubOidcToken(env, fetchImpl);
  if (token) return token;
  throw new FleetLedgerError(
    'No fleet ledger credential: set FLEET_LEDGER_TOKEN or grant id-token: write'
  );
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const retryable = status => status === 429 || status >= 500;

/**
 * @typedef {object} FleetLedgerTransportOptions
 * @property {string} [baseUrl]
 * @property {string} [token]
 * @property {Record<string, string | undefined>} [env]
 * @property {typeof fetch} [fetchImpl]
 * @property {number} [backoffMs]
 */

/**
 * @param {FleetLedgerTransportOptions} [options]
 * @returns {(event: Record<string, unknown>) => Promise<any>}
 */
export function createFleetLedgerTransport({
  baseUrl = process.env.FLEET_LEDGER_URL || DEFAULT_FLEET_LEDGER_URL,
  token,
  env = process.env,
  fetchImpl = fetch,
  backoffMs = 500,
} = {}) {
  let credential = token ?? null;
  return async function send(event) {
    credential ??= await resolveFleetLedgerToken({ env, fetchImpl });
    let lastError = null;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchImpl(new URL(PATH, baseUrl), {
          method: 'POST',
          headers: {
            authorization: `Bearer ${credential}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(event),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = await response.json().catch(() => ({}));
        if (response.ok) return body;
        lastError = new FleetLedgerError(
          `fleet ledger ${event.kind} rejected (${response.status} ${body.code ?? 'unknown'})`,
          { status: response.status, code: body.code ?? null }
        );
        if (!retryable(response.status)) throw lastError;
      } catch (error) {
        if (
          error instanceof FleetLedgerError &&
          !retryable(error.status ?? 500)
        )
          throw error;
        lastError = error;
      }
      if (attempt < ATTEMPTS) await sleep(backoffMs * 2 ** (attempt - 1));
    }
    throw lastError instanceof FleetLedgerError
      ? lastError
      : new FleetLedgerError(
          `fleet ledger ${event.kind} failed: ${lastError?.message ?? lastError}`
        );
  };
}

function usage(input = {}) {
  return {
    inferenceCalls: input.inferenceCalls ?? 0,
    toolCalls: input.toolCalls ?? 0,
    costUsd: input.costUsd ?? 0,
  };
}

/**
 * Start a run and return a handle for its steps and terminal write.
 * `deadlineMs` (from now) or `deadlineAt` is required: past it, a run with
 * no terminal state is marked timed_out, alerts and gets one repair run.
 * The result's `outcome` is 'duplicate' when the same trigger already
 * succeeded; callers should skip the work then.

 * @typedef {object} FleetRunOptions
 * @property {string} agent
 * @property {string} idempotencyKey
 * @property {string} runKey
 * @property {string} triggerKind
 * @property {string} [triggerEventId]
 * @property {number} [deadlineMs]
 * @property {string} [deadlineAt]
 * @property {string} [parentRunId]
 * @property {string} [model]
 * @property {Record<string, unknown>} [metadata]
 * @property {(event: Record<string, unknown>) => Promise<any>} [send]
 * @property {() => Date} [now]
 *
 * @param {FleetRunOptions} options
 */
export async function startFleetRun({
  agent,
  idempotencyKey,
  runKey,
  triggerKind,
  triggerEventId,
  deadlineMs,
  deadlineAt,
  parentRunId,
  model,
  metadata = {},
  send = createFleetLedgerTransport(),
  now = () => new Date(),
}) {
  const deadline =
    deadlineAt ??
    (Number.isFinite(deadlineMs)
      ? new Date(now().getTime() + deadlineMs).toISOString()
      : null);
  if (!deadline)
    throw new FleetLedgerError('startFleetRun needs deadlineMs or deadlineAt');
  const common = { schema: FLEET_LEDGER_SCHEMA, agent, idempotencyKey, runKey };
  const started = await send({
    ...common,
    kind: 'start',
    eventKey: `${runKey}:start`,
    occurredAt: now().toISOString(),
    triggerKind,
    ...(triggerEventId ? { triggerEventId } : {}),
    deadlineAt: deadline,
    ...(parentRunId ? { parentRunId } : {}),
    ...(model ? { model } : {}),
    metadata,
  });
  let steps = 0;
  return {
    runId: started.runId,
    outcome: started.outcome,
    attempts: started.attempts,
    step(name, input = {}) {
      steps += 1;
      return send({
        ...common,
        kind: 'step',
        eventKey: input.eventKey ?? `${runKey}:step:${steps}`,
        occurredAt: now().toISOString(),
        name,
        ...usage(input),
        data: input.data ?? {},
      });
    },
    finish(state, input = {}) {
      return send({
        ...common,
        kind: 'finish',
        eventKey: `${runKey}:finish`,
        occurredAt: now().toISOString(),
        state,
        ...usage(input),
        ...(input.error ? { error: String(input.error).slice(0, 2000) } : {}),
        data: input.data ?? {},
      });
    },
  };
}

/**
 * Wrap one unit of work: start, run, then finish succeeded or failed. The
 * work's own error is rethrown after the failed finish is recorded.
 *
 * @param {FleetRunOptions} options
 * @param {(run: Awaited<ReturnType<typeof startFleetRun>>) => Promise<unknown>} work
 */
export async function withFleetRun(options, work) {
  const run = await startFleetRun(options);
  if (run.outcome === 'duplicate') return { skipped: true, run };
  let result;
  try {
    result = await work(run);
  } catch (error) {
    await run.finish('failed', { error: error?.message ?? String(error) });
    throw error;
  }
  await run.finish('succeeded');
  return { skipped: false, run, result };
}
