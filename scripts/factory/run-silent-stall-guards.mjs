#!/usr/bin/env node
/**
 * Reconcile-path silent-stall guards for merge-queue-green-enroll.
 * Emits jovie.factory-failure/v1 via emitFactoryFailure (Ovie HUD path).
 *
 * api-budget: github-actions-token 12/hr - main push or empty dispatch only; one green-candidate scan plus up to ten required-green timing reads
 * api-budget: linear-requests 6/hr - at most one factory-failure intake write per emitted stall event on reconcile
 */
import { pathToFileURL } from 'node:url';
import { GITHUB_API } from '../../packages/api-client/github.ts';
import { hasParkMarker } from '../lib/auto-ready-provenance.mjs';
import { emitFactoryFailure } from '../lib/factory-failure-event.mjs';
import {
  buildEnqueueGuardEvents,
  summarizeEligibleForFreeze,
} from '../lib/factory-silent-stall-guards.mjs';
import {
  readGreenEnqueueCandidates,
  requiredGreenAt,
} from '../lib/green-enqueue-admission.mjs';

function runUrl(env) {
  if (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID) {
    return `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  }
  return 'https://github.com/JovieInc/Jovie/actions/workflows/merge-queue-green-enroll.yml';
}

async function loadGreenAtByNumber(
  prs,
  { token, fetchImpl, repo, checks, nowMs }
) {
  const map = new Map();
  for (const pr of prs ?? []) {
    if (pr.isDraft || !hasParkMarker(pr.body)) continue;
    if (String(pr.mergeStateStatus ?? '') !== 'CLEAN') continue;
    const timing = await requiredGreenAt(repo, pr.headRefOid, checks, {
      fetchImpl,
      token,
      apiUrl: GITHUB_API,
      nowMs,
    });
    if (timing.ok && timing.greenAt !== null)
      map.set(Number(pr.number), timing.greenAt);
  }
  return map;
}

/**
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   fetchImpl?: typeof fetch,
 *   token?: string,
 *   requiredChecks?: { context: string }[],
 *   emit?: typeof emitFactoryFailure,
 *   nowMs?: number,
 * }} [options]
 */
export async function runSilentStallGuards(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? env.GH_TOKEN ?? env.GITHUB_TOKEN;
  const emit = options.emit ?? emitFactoryFailure;
  const nowMs = options.nowMs ?? Date.now();
  const link = runUrl(env);
  const firstSeen = new Date(nowMs).toISOString();
  const repository = env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const requiredChecks = options.requiredChecks ?? [];
  const receipt = { repo: repository, branch: 'main', requiredChecks };

  const scan = await readGreenEnqueueCandidates(receipt, {
    fetchImpl,
    token,
    apiUrl: GITHUB_API,
    nowMs,
    timeoutMs: 30_000,
  });
  if (!scan.ok) {
    return {
      ok: false,
      reason: scan.reason ?? 'scan-failed',
      emitted: [],
      eligible: [],
    };
  }
  const prs = scan.prs ?? [];
  const greenAtByNumber = requiredChecks.length
    ? await loadGreenAtByNumber(prs, {
        token,
        fetchImpl,
        repo: repository,
        checks: requiredChecks,
        nowMs,
      })
    : new Map();

  const events = buildEnqueueGuardEvents({
    queueFreeze: env.QUEUE_FREEZE ?? env.VARS_QUEUE_FREEZE,
    prs,
    greenAtByNumber,
    nowMs,
    link,
    firstSeen,
  });
  const emitted = [];
  for (const event of events) {
    emitted.push(await emit(event, { env }));
  }
  const eligible = summarizeEligibleForFreeze(prs);
  const summary = {
    ok: true,
    queueFreeze: env.QUEUE_FREEZE ?? env.VARS_QUEUE_FREEZE ?? '',
    eligibleGreenCount: eligible.length,
    eligiblePrNumbers: eligible,
    factoryFailures: events.length,
    emitted,
  };
  process.stdout.write(`${JSON.stringify(summary)}\n`);
  return summary;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runSilentStallGuards().catch(error => {
    process.stderr.write(
      `factory silent-stall guards: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
