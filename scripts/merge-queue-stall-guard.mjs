#!/usr/bin/env node
import { resolve } from 'node:path';
/**
 * Fails red when main has not advanced within the merge-queue stall budget
 * while the native merge queue is non-empty (JOV-17135 / JOV-INV-051), and
 * earlier, when merge_group jobs wait past the runner-wait bar while the queue
 * is non-empty (JOV-17305): starved groups time out before the stall budget.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  evaluateEntry,
  loadRegistry,
  validateRegistry,
} from './lib/automation-registry.mjs';
import { observeMergeGroupRunnerWait } from './lib/observe-merge-group-runner-wait.mjs';
import { observeMergeQueueProgress } from './lib/observe-merge-queue-progress.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const ENTRY_ID = 'github:jovie:merge-queue-progress';

/**
 * @param {{
 *   token: string;
 *   nowMs?: number;
 *   fetchImpl?: typeof fetch;
 *   apiUrl?: string;
 * }} args
 */
export async function evaluateMergeQueueStallGuard({
  token,
  nowMs = Date.now(),
  fetchImpl = fetch,
  apiUrl = process.env.GITHUB_API_URL,
}) {
  const registry = loadRegistry(REPO_ROOT);
  const invalid = validateRegistry(registry);
  if (invalid.length)
    throw new Error(`registry invalid:\n${invalid.join('\n')}`);
  const entry = registry.entries.find(row => row.id === ENTRY_ID);
  if (!entry) throw new Error(`missing registry entry ${ENTRY_ID}`);
  const observation = await observeMergeQueueProgress(entry.receipt, {
    token,
    nowMs,
    fetchImpl,
    apiUrl,
  });
  const row = evaluateEntry(entry, observation, nowMs);
  const stalled = row.critical === true && row.status === 'stale';
  const queued = observation.ok && observation.reason !== 'merge-queue-empty';
  const runnerWait = queued
    ? await observeMergeGroupRunnerWait({
        repo: String(entry.receipt.repo),
        fetchImpl,
        token,
        apiUrl,
        nowMs,
      })
    : { ok: true, starved: false, reason: 'runner-wait-queue-empty' };
  const starved = runnerWait.ok && runnerWait.starved === true;
  return { row, runnerWait, breached: stalled || starved, nowMs };
}

export async function main({ env = process.env, fetchImpl = fetch } = {}) {
  const token = env.GH_TOKEN ?? env.GITHUB_TOKEN ?? '';
  if (!token) throw new Error('GH_TOKEN or GITHUB_TOKEN required');
  const { row, runnerWait, breached } = await evaluateMergeQueueStallGuard({
    token,
    fetchImpl,
  });
  process.stdout.write(
    `${JSON.stringify({ id: row.id, status: row.status, ageMinutes: row.ageMinutes, budgetMinutes: row.budgetMinutes, reason: row.reason, runnerWait: runnerWait.reason, breached })}\n`
  );
  if (breached) {
    const reason = runnerWait.starved ? runnerWait.reason : row.reason;
    process.stderr.write(
      `::error title=Merge Queue Stall Guard::${reason ?? 'merge-queue-stalled'}\n`
    );
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    process.stderr.write(
      `merge-queue-stall-guard: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
