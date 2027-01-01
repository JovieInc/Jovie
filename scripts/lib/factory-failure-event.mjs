/**
 * Fail-loudly event seam (CAMT-87 / CAMT-90).
 *
 * Schema jovie.factory-failure/v1. Linear remediations stay the one store.
 * This module validates the event and files or resolves through the existing
 * remediation intake. It does not add a database, vendor, or second ledger.
 */
import { runGh } from '../../packages/api-client/gh.ts';
import { healPlan, staleNamedMetrics } from './factory-ratchet-registry.mjs';
import {
  applyRemediationDecisionWithRetry,
  remediationIntakeDisabled,
} from './remediation-signal.mjs';

export const FACTORY_FAILURE_SCHEMA = 'jovie.factory-failure/v1';
export const SEVERITIES = Object.freeze(['P0', 'P1', 'P2']);

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateFactoryFailure(event) {
  const errors = [];
  if (!event || typeof event !== 'object' || Array.isArray(event))
    return ['event must be an object'];
  if (event.schema !== FACTORY_FAILURE_SCHEMA)
    errors.push(`schema must be ${FACTORY_FAILURE_SCHEMA}`);
  for (const field of [
    'source',
    'severity',
    'owner',
    'link',
    'firstSeen',
    'fingerprint',
  ]) {
    if (!nonEmpty(event[field])) errors.push(`${field} is required`);
  }
  if (event.severity !== undefined && !SEVERITIES.includes(event.severity))
    errors.push('severity must be P0|P1|P2');
  if (typeof event.acked !== 'boolean') errors.push('acked must be a boolean');
  if (typeof event.needsTim !== 'boolean')
    errors.push('needsTim must be a boolean');
  if (event.firstSeen && !Number.isFinite(Date.parse(event.firstSeen)))
    errors.push('firstSeen must be an ISO timestamp');
  return errors;
}

export function factoryFailureDetail(event) {
  return [
    `schema: ${FACTORY_FAILURE_SCHEMA}`,
    `source: ${event.source}`,
    `severity: ${event.severity}`,
    `owner: ${event.owner}`,
    `link: ${event.link}`,
    `firstSeen: ${event.firstSeen}`,
    `acked: ${event.acked}`,
    `needsTim: ${event.needsTim}`,
    event.detail ? `detail: ${event.detail}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildFactoryFailure({
  source,
  severity = 'P1',
  owner = 'jovie-ci',
  link,
  firstSeen = new Date().toISOString(),
  acked = false,
  fingerprint,
  needsTim = false,
  detail = '',
}) {
  return {
    schema: FACTORY_FAILURE_SCHEMA,
    source,
    severity,
    owner,
    link,
    firstSeen,
    acked,
    fingerprint,
    needsTim,
    detail,
  };
}

/**
 * Emit onto the existing Linear remediation fingerprint.
 * Red opens or updates; recovered resolves. Dry-runs when intake is disabled
 * or no API key is present, and still returns the validated event.
 *
 * @param {object} event
 * @param {{ action?: string, apiKey?: string, fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv }} [options]
 */
export async function emitFactoryFailure(
  event,
  {
    action = 'red',
    apiKey = process.env.LINEAR_API_KEY,
    fetchImpl,
    env = process.env,
  } = {}
) {
  const errors = validateFactoryFailure(event);
  if (errors.length > 0) {
    return { ok: false, action: 'invalid', errors, event };
  }
  if (remediationIntakeDisabled(env) || !apiKey) {
    return {
      ok: true,
      action: 'dry-run',
      reason: remediationIntakeDisabled(env)
        ? 'intake_disabled'
        : 'missing_linear_api_key',
      event,
    };
  }
  const decision =
    action === 'green'
      ? { action: 'green', fingerprint: event.fingerprint }
      : {
          action: 'red',
          fingerprint: event.fingerprint,
          detail: factoryFailureDetail(event),
        };
  const result = await applyRemediationDecisionWithRetry(decision, {
    fingerprint: event.fingerprint,
    source: event.source,
    runUrl: event.link,
    detail: factoryFailureDetail(event),
    apiKey,
    fetchImpl,
  });
  return { ...result, event };
}

/**
 * Auto-heal stale factory metrics, then emit jovie.factory-failure/v1 onto
 * the existing Linear remediation store if the miss remains (CAMT-90).
 *
 * api-budget: github-actions-token 4/hr - one dispatch per stale shipping-slo source
 *
 * @param {string} workflow
 * @param {{ repo?: string, run?: typeof runGh }} [options]
 */
export async function dispatchWorkflow(workflow, { repo, run = runGh } = {}) {
  if (!workflow) return { ok: false, reason: 'no_workflow' };
  const result = await run(
    ['workflow', 'run', workflow, '-R', repo ?? 'JovieInc/Jovie'],
    { priority: 'report' }
  );
  return {
    ok: result.code === 0,
    reason:
      result.code === 0 ? 'dispatched' : result.stderr || 'dispatch_failed',
  };
}

/**
 * @param {{
 *   repoRoot: string,
 *   now?: number,
 *   dispatch?: typeof dispatchWorkflow,
 *   emit?: typeof emitFactoryFailure,
 *   env?: NodeJS.ProcessEnv,
 * }} options
 */
export async function healAndEmit({
  repoRoot,
  now = Date.now(),
  dispatch = dispatchWorkflow,
  emit = emitFactoryFailure,
  env = process.env,
}) {
  const stale = staleNamedMetrics(repoRoot, { now });
  if (stale.length === 0) {
    return { ok: true, action: 'fresh', stale: [], healed: [], emitted: [] };
  }
  const plan = healPlan(stale);
  const healed = [];
  const dispatched = new Map();
  for (const step of plan) {
    if (!step.workflow) {
      healed.push({ ...step, result: { ok: false, reason: 'no_workflow' } });
      continue;
    }
    if (!dispatched.has(step.workflow)) {
      dispatched.set(
        step.workflow,
        await dispatch(step.workflow, {
          repo: env.GITHUB_REPOSITORY,
        })
      );
    }
    healed.push({ ...step, result: dispatched.get(step.workflow) });
  }
  // Dispatch is asynchronous: a successful re-run does not refresh the
  // snapshot in this job. Emit only when heal itself failed, matching the
  // automation-liveness catch-up pattern.
  const healFailed = healed.filter(step => !step.result?.ok);
  const emitted = [];
  const runUrl =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : 'https://github.com/JovieInc/Jovie/actions';
  for (const step of healFailed) {
    const event = buildFactoryFailure({
      source: `factory-heartbeat:${step.id}`,
      severity: 'P1',
      owner: 'jovie-ci',
      link: runUrl,
      fingerprint: `factory-heartbeat-${step.id}`,
      needsTim: false,
      detail: `${step.reason}; heal ${step.action} failed: ${step.result?.reason ?? 'unknown'}`,
    });
    emitted.push(await emit(event, { env }));
  }
  return {
    ok: healFailed.length === 0,
    action: healFailed.length === 0 ? 'healed' : 'emit',
    stale,
    healed,
    remaining: healFailed.map(step => ({ id: step.id, reason: step.reason })),
    emitted,
  };
}
