/** Fail-loudly event seam (CAMT-87 / CAMT-90). Linear remediations stay the one store. */
import { runGh } from '../../packages/api-client/gh.ts';
import {
  buildCapyCreditStallFailure,
  buildFactoryFailure,
  CAPY_CREDIT_STALL_FINGERPRINT,
  emitCapyCreditStallFailure,
  emitFactoryFailure,
  FACTORY_FAILURE_SCHEMA,
  factoryFailureDetail,
  SEVERITIES,
  validateFactoryFailure,
} from './factory-failure-emit.mjs';
import {
  detectRedFlags,
  handleRedFlags,
} from './factory-projection-red-flag.mjs';
import {
  attachForecasts,
  loadHistory,
  missDetail,
  projectedMisses,
} from './factory-ratchet-forecast.mjs';
import {
  healPlan,
  loadRegistry,
  staleNamedMetrics,
} from './factory-ratchet-registry.mjs';

export {
  buildCapyCreditStallFailure,
  buildFactoryFailure,
  CAPY_CREDIT_STALL_FINGERPRINT,
  emitCapyCreditStallFailure,
  emitFactoryFailure,
  FACTORY_FAILURE_SCHEMA,
  factoryFailureDetail,
  SEVERITIES,
  validateFactoryFailure,
};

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
  if (stale.length === 0 && misses.length === 0 && flags.length === 0) {
    return {
      ok: true,
      action: 'fresh',
      stale: [],
      misses: [],
      flags: [],
      healed: [],
      emitted: [],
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
