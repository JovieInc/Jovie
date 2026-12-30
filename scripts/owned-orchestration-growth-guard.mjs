#!/usr/bin/env node
/**
 * node scripts/owned-orchestration-growth-guard.mjs
 *   fail when a PR adds a new owned scheduler, dispatcher, queue, or controller
 *
 * api-budget: github-actions-token 0/hr - reads the local Git diff and files only.
 *
 * Tim freeze, 2026-12-30: we do not own schedulers or controllers. This guard
 * fails a PR that ADDS a new file under the audited factory paths, or that
 * adds a new id to canon/schedulers.json. Edits and deletions of files already
 * on the base stay allowed so running systems are not removed by this check.
 * Product job ticks and UI "controller" components are out of scope.
 *
 * JOV-18503. Wired into PR Fleet Rules beside the schedule-trigger guard.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { diffBase } from './schedule-trigger-guard.mjs';

export const SCHEDULERS_PATH = 'canon/schedulers.json';

/** Directory prefixes from the scheduler-ownership audit. */
export const AUDITED_PREFIXES = Object.freeze([
  'scripts/ovie-factory/',
  'scripts/lanes/',
  'scripts/backlog-orchestrator/',
  'scripts/hostops/',
  'scripts/rae-gem/',
  'scripts/fleet-gate/',
  'workers/mesh-hub/',
  'workers/cron-hub/',
  'workers/prod-liveness/',
  'ops/agents/summer-improvement-loop/',
]);

/** Exact audited files. A rename onto one of these paths is still a new file. */
export const AUDITED_FILES = Object.freeze([
  'scripts/dispatch-kanban.sh',
  'scripts/rolling-ci-dispatch.mjs',
  'scripts/loop-orchestrator.sh',
  'scripts/merge-queue-backend.mjs',
  'scripts/queue-dequeue.mjs',
  'scripts/drain-pr-queue.sh',
  'scripts/security/deepsec-native-controller.mjs',
  'apps/web/lib/actions/fleet/dispatcher.ts',
  'apps/eve-pilot/agent/lib/summer-governed-dispatch.ts',
  'apps/web/scripts/overnight-qa-controller.ts',
  '.github/workflows/ovie-dispatch.yml',
  '.github/workflows/rolling-ci-dispatch.yml',
  '.github/workflows/merge-queue-green-enroll.yml',
  '.github/workflows/serialized-land.yml',
  '.github/workflows/main-red-eject.yml',
  '.github/workflows/runner-heartbeat.yml',
  '.github/workflows/runner-health-monitor.yml',
  '.github/workflows/staging-controller.yml',
  '.github/workflows/production-controller.yml',
  '.github/workflows/production-controller-health.yml',
  '.github/workflows/production-continuity.yml',
  '.github/workflows/remediation-sweep.yml',
  '.github/workflows/captain-watchdog.yml',
  '.github/workflows/ovie-watch.yml',
]);

export const TEST_FILE =
  /(?:\.|\/)(?:test|spec)\.[a-z]+$|__tests__\/|\.contract\.test\./;

export const GUARD_FILE =
  /^scripts\/(?:owned-orchestration-growth|schedule-trigger|watcher-cost|workflow-run-cascade)-guard(?:\.contract)?(?:\.test)?\.mjs$/;

/** Product clocks and UI controllers are not factory orchestration. */
export const PRODUCT_EXCLUDE =
  /^(?:apps\/web\/(?:app\/api\/cron|lib\/ingestion)\/|scripts\/skill-evals\/)/;

/**
 * New factory files whose names are a scheduler, dispatcher, queue, or
 * controller. Scoped so product routes and React controllers stay out.
 */
export const NAME_SCOPE =
  /^(?:scripts\/|\.github\/workflows\/|workers\/|apps\/eve-pilot\/|apps\/web\/(?:lib\/actions\/fleet|scripts)\/|ops\/agents\/)/;

export const ORCHESTRATION_NAME =
  /(?:dispatch|scheduler|controller|watchdog|enroll|orchestrat|serialized[-_]?land|red[-_]?eject|queue[-_]?dequeue|drain[-_]?pr[-_]?queue|continuity[-_]?clock|ops[-_]?tick|cron[-_]?hub|mesh[-_]?hub|goal[-_]?loop|circuit[-_]?breaker|merge[-_]?queue[-_]?(?:intake|backend|green)|factory[-_]?watchdog|heartbeat|prod[-_]?liveness)/i;

const AUDITED_FILE_SET = new Set(AUDITED_FILES);

/** @param {string} root */
function git(root, ...args) {
  const run = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return run.status === 0 ? run.stdout : null;
}

export function isTestOrGuard(file) {
  return TEST_FILE.test(file) || GUARD_FILE.test(file);
}

export function isAuditedPath(file) {
  if (!file || isTestOrGuard(file) || PRODUCT_EXCLUDE.test(file)) return false;
  if (AUDITED_FILE_SET.has(file)) return true;
  if (AUDITED_PREFIXES.some(prefix => file.startsWith(prefix))) return true;
  return NAME_SCOPE.test(file) && ORCHESTRATION_NAME.test(file);
}

/**
 * New paths from `git diff --name-status`. Adds and the destination of a
 * rename count; copies and modifications do not.
 * @param {string} nameStatus
 * @returns {string[]}
 */
export function parseNewFiles(nameStatus) {
  const files = [];
  for (const line of String(nameStatus ?? '').split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const status = parts[0] ?? '';
    if (status.startsWith('A') && parts[1]) files.push(parts[1]);
    else if (status.startsWith('R') && parts[2]) files.push(parts[2]);
  }
  return files;
}

export function collectNewFiles(root, base) {
  return parseNewFiles(
    git(root, 'diff', '--name-status', '--diff-filter=AR', `${base}..HEAD`) ??
      ''
  );
}

/**
 * Scheduler ids declared in canon/schedulers.json.
 * @param {string} text
 * @returns {Set<string> | { invalid: string }}
 */
export function schedulerIdsFromJson(text) {
  if (!text) return new Set();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { invalid: `${SCHEDULERS_PATH} is not valid JSON` };
  }
  const ids = new Set();
  const platforms = parsed?.platforms;
  if (platforms && typeof platforms === 'object') {
    for (const entry of Object.values(platforms)) {
      if (entry && typeof entry === 'object' && entry.id) ids.add(entry.id);
    }
  }
  if (Array.isArray(parsed?.grandfathered)) {
    for (const id of parsed.grandfathered) {
      if (typeof id === 'string' && id) ids.add(id);
    }
  }
  return ids;
}

export function readFileAt(root, rev, path) {
  if (rev === 'WORKTREE') {
    const full = join(root, path);
    return existsSync(full) ? readFileSync(full, 'utf8') : '';
  }
  return git(root, 'show', `${rev}:${path}`) ?? '';
}

/**
 * @param {{ newFiles: string[], baseSchedulerIds: Set<string> | { invalid: string }, headSchedulerIds: Set<string> | { invalid: string } }} input
 * @returns {string[]}
 */
export function evaluateViolations({
  newFiles,
  baseSchedulerIds,
  headSchedulerIds,
}) {
  const errors = [];
  if (
    baseSchedulerIds &&
    typeof baseSchedulerIds === 'object' &&
    'invalid' in baseSchedulerIds
  ) {
    errors.push(String(baseSchedulerIds.invalid));
  }
  if (
    headSchedulerIds &&
    typeof headSchedulerIds === 'object' &&
    'invalid' in headSchedulerIds
  ) {
    errors.push(String(headSchedulerIds.invalid));
  }
  for (const file of newFiles ?? []) {
    if (!isAuditedPath(file)) continue;
    errors.push(
      `${file}: adds a new owned scheduler, dispatcher, queue, or controller. We do not own schedulers or controllers (Tim freeze, 2026-12-30). Use Capy Captains with /goal, the GitHub merge queue, or vendor cron/deploy config.`
    );
  }
  const baseIds =
    baseSchedulerIds instanceof Set ? baseSchedulerIds : new Set();
  const headIds =
    headSchedulerIds instanceof Set ? headSchedulerIds : new Set();
  for (const id of [...headIds].sort()) {
    if (baseIds.has(id)) continue;
    errors.push(
      `${SCHEDULERS_PATH}: adds scheduler id ${id}. The shared scheduler registry must not grow.`
    );
  }
  return errors;
}

export function main(root = process.cwd(), env = process.env) {
  const base = diffBase(root, env);
  if (!base) {
    process.stdout.write(
      'owned-orchestration-growth-guard: no diff base (origin/main); skipping\n'
    );
    return 0;
  }
  const newFiles = collectNewFiles(root, base);
  const errors = evaluateViolations({
    newFiles,
    baseSchedulerIds: schedulerIdsFromJson(
      readFileAt(root, base, SCHEDULERS_PATH)
    ),
    headSchedulerIds: schedulerIdsFromJson(
      readFileAt(root, 'WORKTREE', SCHEDULERS_PATH)
    ),
  });
  for (const error of errors) {
    process.stderr.write(`owned-orchestration-growth-guard: ${error}\n`);
  }
  process.stdout.write(
    `owned-orchestration-growth-guard: ${errors.length ? 'FAIL' : 'ok'} (${newFiles.length} new file(s) scanned)\n`
  );
  return errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  process.exitCode = main(root);
}
