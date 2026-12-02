#!/usr/bin/env node
// api-budget: github-actions-token 6/hr - one evidence read and at most one dispatch per stale liveness bucket.
import { pathToFileURL } from 'node:url';
import { createGitHubClient } from '../packages/api-client/github.ts';
import { loadRegistry } from './lib/automation-registry.mjs';

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 20;
const ACTIVE = new Set([
  'queued',
  'in_progress',
  'requested',
  'waiting',
  'pending',
]);

/**
 * @param {{rest: (method: string, path: string, body?: unknown, options?: {priority?: 'poll', maxAttempts: number}) =>
 * Promise<{status: number, json: () => unknown}>}} github
 * @param {{repo: string, workflow: string, branch: string, conclusions: string[]}} receipt
 * @param {number} budgetMinutes
 * @param {number} [now]
 */
export async function catchUpCostGate(
  github,
  receipt,
  budgetMinutes,
  now = Date.now()
) {
  const workflow = `/repos/${receipt.repo}/actions/workflows/${receipt.workflow}`;
  const response = await github.rest(
    'GET',
    `${workflow}/runs?branch=${encodeURIComponent(receipt.branch)}&per_page=30`,
    undefined,
    { priority: 'poll', maxAttempts: 1 }
  );
  if (response.status !== 200)
    throw new Error(`Cost gate runs unavailable (HTTP ${response.status})`);

  const body = /** @type {{workflow_runs?: unknown} | null} */ (
    await response.json()
  );
  const runs = body?.workflow_runs;
  if (!Array.isArray(runs) || runs.length === 0)
    throw new Error('Cost gate run history is missing');
  let hasCompletedHeartbeat = false;
  for (const run of runs) {
    const created = Date.parse(run?.created_at);
    const updated = Date.parse(run?.updated_at);
    if (
      run?.head_branch !== receipt.branch ||
      !Number.isFinite(created) ||
      !Number.isFinite(updated) ||
      !(run.status === 'completed' || ACTIVE.has(run.status))
    ) {
      throw new Error('Cost gate run history is unreadable');
    }
    if (ACTIVE.has(run.status) || now - created < RETRY_MINUTES * MINUTE_MS) {
      return 'run-active-or-recent';
    }
    if (receipt.conclusions.includes(run.conclusion)) {
      hasCompletedHeartbeat = true;
      if (Math.floor((now - updated) / MINUTE_MS) <= budgetMinutes) {
        return 'heartbeat-recovered';
      }
    }
  }
  if (!hasCompletedHeartbeat)
    throw new Error('Cost gate completed heartbeat is missing');

  const dispatch = await github.rest(
    'POST',
    `${workflow}/dispatches`,
    { ref: receipt.branch, inputs: { heartbeat_catchup: true } },
    { maxAttempts: 1 }
  );
  if (dispatch.status !== 204 && dispatch.status !== 200) {
    throw new Error(`Cost gate dispatch failed (HTTP ${dispatch.status})`);
  }
  return 'dispatch-requested';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const entry = loadRegistry(process.cwd()).entries.find(
      row =>
        row.id === 'github:jovie:cost-anomaly-gate' && row.status === 'live'
    );
    if (
      !entry ||
      entry.receipt.repo !== process.env.GITHUB_REPOSITORY ||
      !process.env.GH_TOKEN
    ) {
      throw new Error('Missing cost gate registry entry or GitHub context');
    }
    const result = await catchUpCostGate(
      createGitHubClient({ token: process.env.GH_TOKEN }),
      entry.receipt,
      entry.heartbeat.maxSilenceMinutes
    );
    console.log(`Cost gate catch-up: ${result}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
