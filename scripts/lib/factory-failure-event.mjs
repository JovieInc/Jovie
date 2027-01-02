/** Fail-loudly event seam (CAMT-87 / CAMT-90). Linear remediations stay the one store. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runGh } from '../../packages/api-client/gh.ts';
import {
  detectRedFlags,
  handleRedFlags,
} from './factory-projection-red-flag.mjs';
import {
  attachForecasts,
  INITIATIVES_PATH,
  loadHistory,
  missDetail,
  projectedMisses,
} from './factory-ratchet-forecast.mjs';
import {
  healPlan,
  loadRegistry,
  staleNamedMetrics,
} from './factory-ratchet-registry.mjs';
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
 *   stale?: ReturnType<typeof staleNamedMetrics>,
 *   dispatch?: typeof dispatchWorkflow,
 *   emit?: typeof emitFactoryFailure,
 *   env?: NodeJS.ProcessEnv,
 *   remediate?: (flag: object, action: string) => Promise<{ ok: boolean }>,
 *   founderQueue?: object[],
 * }} options
 */
export async function healAndEmit({
  repoRoot,
  now = Date.now(),
  stale: staleOverride,
  dispatch = dispatchWorkflow,
  emit = emitFactoryFailure,
  env = process.env,
  remediate,
  founderQueue = [],
}) {
  const stale = staleOverride ?? staleNamedMetrics(repoRoot, { now });
  const registry = attachForecasts(loadRegistry(repoRoot), repoRoot, now);
  const misses = projectedMisses(registry);
  const flags = detectRedFlags(registry, loadHistory(repoRoot), now);
  const issueIds = new Set(
    registry.initiatives
      .filter(item => item.kind === 'issue')
      .map(item => item.id)
  );
  const isIssueDeadline = flag =>
    flag.kind === 'deadline-cross' && issueIds.has(flag.id);
  const deadlines = flags.filter(isIssueDeadline);
  const runUrl =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : 'https://github.com/JovieInc/Jovie/actions';
  const emitted = [];
  let deadlineResult;
  if (deadlines.length > 0 || existsSync(join(repoRoot, INITIATIVES_PATH))) {
    const event = buildFactoryFailure({
      source: 'factory-red-flag:linear-deadlines',
      severity: 'P1',
      link: runUrl,
      firstSeen: new Date(now).toISOString(),
      fingerprint: 'factory-red-flag-linear-deadlines',
      detail: [
        `${deadlines.length} Linear issues crossed their deadline forecast.`,
        ...deadlines
          .sort((a, b) => a.id.localeCompare(b.id))
          .map(
            flag =>
              `- ${flag.id} — due ${flag.oldValue}${flag.newProjected ? `; projected ${flag.newProjected}` : ''}`
          ),
      ].join('\n'),
    });
    deadlineResult = await emit(event, {
      env,
      action: deadlines.length > 0 ? 'red' : 'green',
    });
    emitted.push(deadlineResult);
  }
  const deadlineWriteFailed = deadlineResult?.ok === false;
  if (
    !deadlineWriteFailed &&
    stale.length === 0 &&
    misses.length === 0 &&
    flags.length === 0
  ) {
    return {
      ok: true,
      action: 'fresh',
      stale: [],
      misses: [],
      flags: [],
      healed: [],
      emitted,
      founderQueue,
    };
  }
  const plan = healPlan(stale);
  const healed = [];
  const dispatched = new Map();
  for (const step of plan) {
    if (step.workflow && !dispatched.has(step.workflow)) {
      dispatched.set(
        step.workflow,
        await dispatch(step.workflow, { repo: env.GITHUB_REPOSITORY })
      );
    }
    healed.push({
      ...step,
      result: step.workflow
        ? dispatched.get(step.workflow)
        : { ok: false, reason: 'no_workflow' },
    });
  }
  // Dispatch is asynchronous: a successful re-run does not refresh the
  // snapshot in this job. Emit only when heal itself failed, matching the
  // automation-liveness catch-up pattern.
  const healFailed = healed.filter(step => !step.result?.ok);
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
  for (const miss of misses) {
    const event = buildFactoryFailure({
      source: `factory-forecast:${miss.id}`,
      severity: 'P1',
      owner: 'jovie-ci',
      link: runUrl,
      fingerprint: `factory-forecast-${miss.id}`,
      needsTim: false,
      detail: missDetail(miss),
    });
    emitted.push(await emit(event, { env }));
  }
  const red = await handleRedFlags(flags, {
    nowMs: now,
    queue: founderQueue,
    repoRoot,
    env,
    remediate:
      remediate ??
      (async (flag, action) => {
        if (isIssueDeadline(flag)) return { ok: !deadlineWriteFailed, action };
        if (action === 'retry' && flag.id === 'mq-failure-rate') {
          if (!dispatched.has('shipping-slo.yml')) {
            dispatched.set(
              'shipping-slo.yml',
              await dispatch('shipping-slo.yml', {
                repo: env.GITHUB_REPOSITORY,
              })
            );
          }
          return dispatched.get('shipping-slo.yml');
        }
        const event = buildFactoryFailure({
          source: `factory-red-flag:${flag.id}`,
          severity: 'P1',
          owner: flag.owner || 'jovie-ci',
          link: runUrl,
          fingerprint: `factory-red-flag-${flag.id}`,
          needsTim: false,
          detail: `${flag.kind}; remediate ${action}`,
        });
        const filed = await emit(event, { env });
        return { ok: filed.ok !== false, action };
      }),
  });
  for (const item of red.handled) {
    if (item.sms !== 'queued') continue;
    const flag = flags.find(entry => entry.id === item.id);
    const event = buildFactoryFailure({
      source: `factory-red-flag:${item.id}`,
      severity: 'P0',
      owner: flag?.owner || 'tim',
      link: runUrl,
      fingerprint: `factory-red-flag-sms-${item.id}`,
      needsTim: true,
      detail: `founder-text queued on ${'/ovie/v1/customer-voice/alerts'}`,
    });
    emitted.push(await emit(event, { env }));
  }
  const failed =
    deadlineWriteFailed ||
    healFailed.length > 0 ||
    misses.length > 0 ||
    red.queue.some(a => a.state !== 'sent');
  return {
    ok: !failed,
    action: failed ? 'emit' : 'healed',
    stale,
    misses,
    flags,
    healed,
    remaining: healFailed.map(step => ({ id: step.id, reason: step.reason })),
    emitted,
    founderQueue: red.queue,
    redFlags: red.handled,
  };
}
