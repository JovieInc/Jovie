#!/usr/bin/env node
/**
 * Decide which Golden Path steps the served release re-certifies (JOV-14402).
 *
 *   node scripts/golden-path-cert-reuse.mjs checkers --ledger ledger.json
 *     --repository owner/name --out checkers.json
 *   node scripts/golden-path-cert-reuse.mjs decide --served-sha SHA
 *     --ledger ledger.json [--checkers checkers.json] [--force true]
 *     [--plan-out FILE] [--github-output FILE]
 *
 * `checkers` reads, for each run a step's pass came from, the commit that
 * run checked out (gh api via packages/api-client), writes them to --out and prints
 * them one per line so the workflow can fetch them. `decide` re-certifies a
 * step already certified on the served SHA when the certification producer
 * (code or Pen design) changed between that commit and this checkout; a run
 * whose checker is unknown re-certifies too.
 *
 * --ledger is the body of GET /api/internal/ovie/golden-path-evidence. For
 * each step with a pass on an earlier release, the step's scope is diffed
 * from the SHA that actually exercised it to the served SHA (both trees, so
 * deletes and renames count), and the certification producer is diffed from
 * that SHA to this checkout. Untouched steps carry forward; touched ones
 * re-certify; steps that already passed on the served SHA need nothing.
 *
 * It fails toward certifying: an unreadable ledger, a missing commit or any
 * error re-certifies every step. It always exits 0 so a decision problem
 * never fails the resolver job (that would page).
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  allCurrent,
  decideCarry,
  exercisedPass,
  isProducerPath,
  readLedgerCertifications,
  runIdOf,
} from './lib/golden-path-cert-reuse.mjs';
import {
  changedPathsBetween,
  loadStepScopeConfig,
  producerScope,
  touchedSteps,
  withTree,
} from './lib/golden-path-step-scope.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHA = /^[0-9a-f]{40}$/u;
export const CHECKERS_SCHEMA = 'jovie.golden-path-checkers/v1';

/** @param {string | undefined} path */
function readLedgerFile(path) {
  if (!path) return null;
  try {
    return readLedgerCertifications(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
}

/** @param {string} root */
function headSha(root) {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error('git rev-parse failed');
  return result.stdout.trim();
}

/**
 * Which steps changed between `fromSha` (the step's exercised release) and
 * the served release, or since then in the certification producer.
 * @param {{ root: string, servedSha: string, head: string }} input
 * @returns {(fromSha: string) => import('./lib/golden-path-cert-reuse.mjs').Touched}
 */
export function gitTouched({ root, servedSha, head }) {
  const producer = new Set(
    producerScope(root, { config: loadStepScopeConfig(root) })
  );
  return fromSha => {
    const changedProducer = changedPathsBetween(root, fromSha, head).find(
      path => isProducerPath(path, producer)
    );
    if (changedProducer)
      return {
        all: true,
        steps: [],
        reason: `certification code changed since ${fromSha.slice(0, 8)} (${changedProducer})`,
      };
    const changed = changedPathsBetween(root, fromSha, servedSha);
    return withTree(root, fromSha, oldTree =>
      withTree(root, servedSha, newTree =>
        touchedSteps(changed, [oldTree, newTree], { configRoot: root })
      )
    );
  };
}

/**
 * Whether the checker changed since the run that judged a pass: the producer
 * diff from that run's checkout (`runs`, from `checkers`) to this one. A run
 * with no known checkout re-certifies.
 * @param {{ root: string, head: string, runs: Record<string, string> }} input
 * @returns {(pass: import('./lib/golden-path-cert-reuse.mjs').PassRef) => import('./lib/golden-path-cert-reuse.mjs').Touched}
 */
export function gitChecker({ root, head, runs }) {
  const producer = new Set(
    producerScope(root, { config: loadStepScopeConfig(root) })
  );
  return pass => {
    const runSha = pass.runUrl ? runs[pass.runUrl] : undefined;
    if (!runSha || !SHA.test(runSha))
      return {
        all: true,
        steps: [],
        reason: `the checker of ${pass.runUrl ?? 'an unknown run'} is unknown`,
      };
    const changed = changedPathsBetween(root, runSha, head).find(path =>
      isProducerPath(path, producer)
    );
    return changed
      ? {
          all: true,
          steps: [],
          reason: `the checker changed since ${pass.runUrl} judged it (${changed})`,
        }
      : { all: false, steps: [] };
  };
}

/**
 * The commit each run behind a step's pass checked out, by runUrl, read
 * through the GitHub client layer (packages/api-client runGh -> gh api).
 * Runs of another repository and failed or deferred lookups are left out
 * (they re-certify).
 * @param {{ ledger: import('./lib/golden-path-cert-reuse.mjs').LedgerCertifications | null, repository: string, run?: ((args: readonly string[], options?: object) => Promise<{ code: number, stdout: string, deferred?: boolean }>) | null }} input
 * @returns {Promise<Record<string, string>>}
 */
export async function resolveCheckers({ ledger, repository, run = null }) {
  /** @type {Record<string, string>} */
  const runs = {};
  const urls = new Set(
    Object.values(ledger?.surfaces ?? {})
      .map(s => (s.lastPassed ? exercisedPass(s.lastPassed).runUrl : null))
      .filter(url => url !== null)
  );
  const ids = [...urls]
    .map(
      url =>
        /** @type {[string, string | null]} */ ([url, runIdOf(url, repository)])
    )
    .filter(([, id]) => id !== null);
  if (ids.length === 0) return runs;
  const runGh = run ?? (await import('../packages/api-client/gh.ts')).runGh;
  for (const [url, id] of ids) {
    try {
      const result = await runGh(
        ['api', `repos/${repository}/actions/runs/${id}`],
        { priority: 'default', maxWaitMs: 60_000 }
      );
      if (result.deferred || result.code !== 0) continue;
      const body = JSON.parse(result.stdout);
      if (String(body?.id) === id && SHA.test(String(body?.head_sha)))
        runs[url] = body.head_sha;
    } catch {
      // Unknown checker: decide re-certifies the steps it judged.
    }
  }
  return runs;
}

/** @param {string | undefined} path @returns {Record<string, string>} */
function readCheckersFile(path) {
  if (!path) return {};
  try {
    const body = JSON.parse(readFileSync(path, 'utf8'));
    if (body?.schema !== CHECKERS_SCHEMA || typeof body.runs !== 'object')
      return {};
    return Object.fromEntries(
      Object.entries(body.runs ?? {}).filter(([, sha]) => SHA.test(String(sha)))
    );
  } catch {
    return {};
  }
}

/** @param {string[]} rest */
async function checkersCommand(rest) {
  const { values } = parseArgs({
    args: rest,
    options: {
      ledger: { type: 'string' },
      repository: { type: 'string' },
      out: { type: 'string' },
    },
  });
  let runs = {};
  try {
    runs = await resolveCheckers({
      ledger: readLedgerFile(values.ledger),
      repository: String(values.repository ?? ''),
    });
  } catch (error) {
    console.error(
      `checker lookup failed (${error instanceof Error ? error.message : 'unknown'}); those steps re-certify`
    );
  }
  if (values.out)
    writeFileSync(
      values.out,
      `${JSON.stringify({ schema: CHECKERS_SCHEMA, runs })}\n`
    );
  for (const sha of new Set(Object.values(runs))) console.log(sha);
  return 0;
}

/**
 * @param {import('./lib/golden-path-cert-reuse.mjs').CarryPlan} plan
 * @returns {string[]}
 */
export function planLines(plan) {
  const short = plan.servedSha.slice(0, 8);
  if (allCurrent(plan))
    return [
      `Golden Path: every step is already certified on ${short}; nothing to run.`,
    ];
  return [
    `Golden Path on ${short}: ${plan.recertify.length} to certify, ${plan.carried.length} carried, ${plan.current.length} already certified.`,
    ...plan.recertify.map(r => `- certify ${r.surface}: ${r.why}`),
    ...plan.carried.map(
      c =>
        `- carry ${c.surface} from ${c.from.sha.slice(0, 8)} (${c.from.runUrl ?? 'run unknown'})`
    ),
    ...plan.current.map(id => `- ${id} already certified on ${short}`),
  ];
}

/**
 * `decide` returns its exit code; `checkers` returns a promise of it.
 * @param {string[]} [argv] @param {NodeJS.ProcessEnv} [env]
 */
export function main(argv = process.argv.slice(2), env = process.env) {
  const [command, ...rest] = argv;
  if (command === 'checkers') return checkersCommand(rest);
  if (command !== 'decide') {
    process.stderr.write('usage: golden-path-cert-reuse.mjs decide ...\n');
    return 64;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      'served-sha': { type: 'string' },
      ledger: { type: 'string' },
      checkers: { type: 'string' },
      force: { type: 'string', default: 'false' },
      'plan-out': { type: 'string' },
      'github-output': { type: 'string' },
    },
  });
  const servedSha = String(values['served-sha'] ?? '');
  let plan;
  try {
    const head = headSha(ROOT);
    plan = decideCarry({
      servedSha,
      ledger: readLedgerFile(values.ledger),
      force: values.force === 'true',
      touched: gitTouched({ root: ROOT, servedSha, head }),
      checker: gitChecker({
        root: ROOT,
        head,
        runs: readCheckersFile(values.checkers),
      }),
    });
  } catch (error) {
    console.log(
      `::warning::Carry decision failed (${error instanceof Error ? error.message : 'unknown'}); certifying every step.`
    );
    plan = decideCarry({
      servedSha,
      ledger: null,
      touched: () => ({ all: true, steps: [] }),
    });
  }
  const lines = planLines(plan);
  for (const line of lines) console.log(line);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  const json = JSON.stringify(plan);
  if (values['plan-out']) writeFileSync(values['plan-out'], `${json}\n`);
  if (values['github-output'])
    appendFileSync(
      values['github-output'],
      `${[
        `all_current=${allCurrent(plan)}`,
        `recertify=${plan.recertify.map(r => r.surface).join(' ')}`,
        `carried=${plan.carried.map(c => c.surface).join(' ')}`,
        `plan_b64=${Buffer.from(json).toString('base64')}`,
      ].join('\n')}\n`
    );
  return 0;
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  Promise.resolve()
    .then(() => main())
    .then(
      code => {
        process.exitCode = code;
      },
      error => {
        process.stderr.write(
          `${error instanceof Error ? error.message : error}\n`
        );
        process.exitCode = 2;
      }
    );
}
