#!/usr/bin/env node
/**
 * Auto-heal stale factory metrics, then emit jovie.factory-failure/v1 onto
 * the existing Linear remediation store if the miss remains (CAMT-90).
 *
 * Heal first: re-run the source workflow. Project-thread reassignment and
 * queue re-enqueue stay with their existing owners; this script records the
 * planned action and emits when a live metric is still stale after heal.
 *
 * api-budget: github-actions-token 4/hr - one dispatch per stale shipping-slo source
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGh } from '../packages/api-client/gh.ts';
import {
  buildFactoryFailure,
  emitFactoryFailure,
} from './lib/factory-failure-event.mjs';
import { healPlan, staleNamedMetrics } from './lib/factory-heartbeat-sla.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {string | null | undefined} workflow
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

export async function healAndEmit({
  repoRoot = ROOT,
  now = Date.now(),
  dispatch = dispatchWorkflow,
  emit = emitFactoryFailure,
  env = process.env,
} = {}) {
  const stale = staleNamedMetrics(repoRoot, { now });
  if (stale.length === 0) {
    return { ok: true, action: 'fresh', stale: [], healed: [], emitted: [] };
  }
  const plan = healPlan(stale);
  const healed = [];
  const dispatched = new Set();
  for (const step of plan) {
    if (step.workflow && !dispatched.has(step.workflow)) {
      dispatched.add(step.workflow);
      healed.push({
        ...step,
        result: await dispatch(step.workflow, {
          repo: env.GITHUB_REPOSITORY,
        }),
      });
    } else {
      healed.push({ ...step, result: { ok: false, reason: 'no_workflow' } });
    }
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

export async function main(repoRoot = ROOT) {
  const result = await healAndEmit({ repoRoot });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.ok ? 0 : 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const code = await main();
  process.exit(code);
}
