#!/usr/bin/env node
/**
 * node scripts/owned-orchestration-growth-guard.mjs
 *   fail when a PR adds owned scheduling, dispatch, or merge/agent control code
 *
 * api-budget: github-actions-token 0/hr - reads the local Git diff and files only.
 *
 * Tim freeze, 2026-12-30: we do not own schedulers or controllers. Blocks new
 * orchestration by filename *and* by what the added file actually does
 * (schedule / dispatch / control loops, worker/agent spawn, lease controllers).
 * Renaming `factory-heartbeat-sla.mjs` → `factory-ratchet-sla.mjs` does not
 * evade the behavior check. Exceptions: canon/owned-orchestration-growth-exceptions.json.
 *
 * JOV-18503. Enforced via .github/workflows/owned-orchestration-growth-evidence.yml
 * (required through PR Ready); not PR Fleet Rules (avoids lane-fix-relay side effects).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  isPathClearlyOutOfScope,
  shouldBlockNewOwnedOrchestrationFile,
  WORKFLOW_PATH,
} from './lib/owned-orchestration-classify.mjs';
import { loadExceptions } from './lib/owned-orchestration-exceptions.mjs';
import { diffBase } from './schedule-trigger-guard.mjs';

export { shouldBlockNewOwnedOrchestrationFile } from './lib/owned-orchestration-classify.mjs';
export { loadExceptions } from './lib/owned-orchestration-exceptions.mjs';

export const SCHEDULERS_PATH = 'canon/schedulers.json';

/** Known orchestration entrypoints — a newly added path is blocked outright. */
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

export const FREEZE_GUARD_ARTIFACT =
  /^\.github\/workflows\/owned-orchestration-growth-evidence\.ya?ml$|^scripts\/owned-orchestration-growth-(?:guard|replay)\.mjs$/;

export const GUARD_FILE =
  /^scripts\/(?:owned-orchestration-growth|schedule-trigger|watcher-cost|workflow-run-cascade)-guard(?:\.contract)?(?:\.test)?\.mjs$|^scripts\/owned-orchestration-growth-replay\.mjs$|^scripts\/lib\/owned-orchestration-/;

export const PRODUCT_EXCLUDE =
  /^(?:apps\/web\/(?:app\/api\/cron|lib\/ingestion)\/|scripts\/skill-evals\/)/;

export const NAME_SCOPE =
  /^(?:scripts\/|\.github\/workflows\/|workers\/|apps\/eve-pilot\/|apps\/web\/(?:lib\/actions\/fleet|scripts)\/|ops\/agents\/)/;

export const ORCHESTRATION_NAME =
  /(?:dispatch|scheduler|controller|watchdog|enroll|orchestrat|serialized[-_]?land|red[-_]?eject|queue[-_]?dequeue|drain[-_]?pr[-_]?queue|continuity[-_]?clock|ops[-_]?tick|cron[-_]?hub|mesh[-_]?hub|goal[-_]?loop|circuit[-_]?breaker|merge[-_]?queue[-_]?(?:intake|backend|green)|factory[-_]?watchdog|heartbeat|prod[-_]?liveness)/i;

/** Trees where new orchestration files are judged by content, not path alone. */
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
  return (
    TEST_FILE.test(file) ||
    GUARD_FILE.test(file) ||
    FREEZE_GUARD_ARTIFACT.test(file)
  );
}

export function isUnderAuditedPrefix(file) {
  return AUDITED_PREFIXES.some(prefix => file.startsWith(prefix));
}

/**
 * Whether a new file should be considered at all (before reading content).
 * Guarded trees (`NAME_SCOPE`) are always candidates so an innocuous rename
 * still reaches the behavior classifier.
 * @param {string} file
 */
export function isCandidatePath(file) {
  if (!file || isTestOrGuard(file) || PRODUCT_EXCLUDE.test(file)) return false;
  if (isPathClearlyOutOfScope(file)) return false;
  if (WORKFLOW_PATH.test(file) && !FREEZE_GUARD_ARTIFACT.test(file)) {
    return true;
  }
  if (AUDITED_FILE_SET.has(file)) return true;
  if (isUnderAuditedPrefix(file)) return true;
  if (NAME_SCOPE.test(file)) return true;
  return false;
}

/**
 * Diff base for PR evidence: merge-base when head and event base are pinned.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ base: string | null, headRef: string }}
 */
export function resolveOwnedOrchDiffBase(root, env = process.env) {
  const headRef = env.OWNED_ORCH_HEAD_REF?.trim() || 'HEAD';
  let base = env.TURBO_SCM_BASE?.trim() || diffBase(root, env);
  if (!base) return { base: null, headRef };
  const merged = git(root, 'merge-base', base, headRef)?.trim();
  if (merged) base = merged;
  return { base, headRef };
}

/**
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

/**
 * @param {string} root
 * @param {string} base
 * @param {string} [headRef]
 */
export function collectNewFiles(root, base, headRef = 'HEAD') {
  return parseNewFiles(
    git(
      root,
      'diff',
      '--name-status',
      '--diff-filter=AR',
      `${base}..${headRef}`
    ) ?? ''
  );
}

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
 * @param {string} root
 * @param {string} file
 * @param {string} headRef
 */
export function readHeadContent(root, file, headRef) {
  if (headRef === 'WORKTREE' || headRef === 'HEAD') {
    const full = join(root, file);
    if (existsSync(full)) return readFileSync(full, 'utf8');
  }
  return readFileAt(root, headRef, file);
}

/**
 * @param {{
 *   root: string,
 *   newFiles: string[],
 *   headRef: string,
 *   exceptionPaths: Set<string>,
 *   baseSchedulerIds: Set<string> | { invalid: string },
 *   headSchedulerIds: Set<string> | { invalid: string },
 * }} input
 * @returns {string[]}
 */
export function evaluateViolations({
  root,
  newFiles,
  headRef = 'HEAD',
  exceptionPaths = new Set(),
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
    if (!isCandidatePath(file)) continue;
    if (AUDITED_FILE_SET.has(file) && !exceptionPaths.has(file)) {
      errors.push(
        `${file}: adds a known orchestration entrypoint (Tim freeze, 2026-12-30). We do not own schedulers or controllers.`
      );
      continue;
    }
    const basename = file.split('/').pop() ?? '';
    if (
      ORCHESTRATION_NAME.test(basename) &&
      !exceptionPaths.has(file) &&
      (isUnderAuditedPrefix(file) || NAME_SCOPE.test(file))
    ) {
      errors.push(
        `${file}: adds scheduling, dispatch, or agent/merge control. We do not own schedulers or controllers (Tim freeze, 2026-12-30). Use Capy Captains with /goal, the GitHub merge queue, or vendor cron/deploy config.`
      );
      continue;
    }
    // Filename missed (rename to factory-ratchet-sla.mjs / foo.mjs): read body.
    const content = readHeadContent(root, file, headRef);
    if (
      shouldBlockNewOwnedOrchestrationFile(file, content, exceptionPaths) &&
      isCandidatePath(file)
    ) {
      errors.push(
        `${file}: adds scheduling, dispatch, or agent/merge control. We do not own schedulers or controllers (Tim freeze, 2026-12-30). Use Capy Captains with /goal, the GitHub merge queue, or vendor cron/deploy config.`
      );
    }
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
  const { base, headRef } = resolveOwnedOrchDiffBase(root, env);
  if (!base) {
    process.stdout.write(
      'owned-orchestration-growth-guard: no diff base (origin/main); skipping\n'
    );
    return 0;
  }
  const { paths: exceptionPaths, errors: exceptionErrors } =
    loadExceptions(root);
  if (exceptionErrors.length) {
    for (const error of exceptionErrors) process.stderr.write(`${error}\n`);
    return 1;
  }
  const newFiles = collectNewFiles(root, base, headRef);
  const errors = [
    ...exceptionErrors,
    ...evaluateViolations({
      root,
      newFiles,
      headRef,
      exceptionPaths,
      baseSchedulerIds: schedulerIdsFromJson(
        readFileAt(root, base, SCHEDULERS_PATH)
      ),
      headSchedulerIds: schedulerIdsFromJson(
        readFileAt(root, headRef, SCHEDULERS_PATH)
      ),
    }),
  ];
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
