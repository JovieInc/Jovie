#!/usr/bin/env node
// api-budget: github-app-core 30/hr - bump PR health and optional ci dispatch per Company guards run
// Fail consumer CI only when an open compounding/ci-pin-* bump PR has been red >24h.
import { fileURLToPath } from 'node:url';

export const STALE_RED_MS = 24 * 3_600_000;

/**
 * @typedef {{ head?: { ref?: string, sha?: string }, number?: number }} OpenPullRequest
 * @typedef {{ status?: string, conclusion?: string, completed_at?: string }} GitHubCheckRun
 * @typedef {{ check_runs?: GitHubCheckRun[] }} CheckRunsResponse
 */

const isSha = sha => typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha);

/** @returns {Promise<unknown>} */
async function githubRest(token, method, path, body) {
  const { createGitHubClient } = await import(
    '../../packages/api-client/github.ts'
  );
  const client = createGitHubClient({ token });
  const response = await client.rest(method, path, body, {
    priority: 'report',
    signal: AbortSignal.timeout(20_000),
    timeoutMs: 20_000,
    maxAttempts: 2,
    maxWaitMs: 2_000,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`${method} ${path}: HTTP ${response.status}`);
  }
  return response.status === 204 ? null : response.json();
}

/**
 * @param {string} ownerRepo - e.g. JovieInc/Jovie
 * @param {object} [opts]
 * @param {string} [opts.token]
 * @param {number} [opts.now]
 */
export async function evaluateBumpPrHealth(
  ownerRepo,
  { token = process.env.GITHUB_TOKEN, now = Date.now() } = {}
) {
  if (!token) throw new Error('GITHUB_TOKEN required for bump PR health');
  const [owner, repo] = ownerRepo.split('/');
  const bumpsRaw = await githubRest(
    token,
    'GET',
    `/repos/${owner}/${repo}/pulls?state=open&per_page=30&head=${owner}:compounding/ci-pin-`
  );
  /** @type {OpenPullRequest[]} */
  const openBumps = (Array.isArray(bumpsRaw) ? bumpsRaw : []).filter(p =>
    p.head?.ref?.startsWith('compounding/ci-pin-')
  );
  if (!openBumps.length) {
    return { ok: true, level: 'ok', openBumps: 0 };
  }

  for (const pr of openBumps) {
    const rollupRaw = await githubRest(
      token,
      'GET',
      `/repos/${owner}/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`
    );
    /** @type {CheckRunsResponse} */
    const rollup = /** @type {CheckRunsResponse} */ (rollupRaw ?? {});
    const runs = rollup.check_runs ?? [];
    const failing = runs.filter(
      c => c.status === 'completed' && c.conclusion === 'failure'
    );
    if (!failing.length) continue;
    const failedAt = Math.max(
      ...failing
        .map(c => (c.completed_at ? Date.parse(c.completed_at) : Number.NaN))
        .filter(Number.isFinite)
    );
    const ageMs = now - failedAt;
    if (Number.isFinite(failedAt) && ageMs > STALE_RED_MS) {
      return {
        ok: false,
        level: 'fail',
        reason: `open bump PR #${pr.number} (${pr.head.ref}) has been failing checks for ${(ageMs / 3_600_000).toFixed(0)}h (limit 24h)`,
        pr: pr.number,
        headRef: pr.head.ref,
      };
    }
  }
  return { ok: true, level: 'ok', openBumps: openBumps.length };
}

export async function requestPinBumpDispatch({
  consumerRepo = process.env.GITHUB_REPOSITORY,
  pinned = process.env.CI_PIN,
  token = process.env.GITHUB_TOKEN,
} = {}) {
  if (!token || !consumerRepo)
    return { dispatched: false, reason: 'missing token or repository' };
  if (!isSha(pinned)) return { dispatched: false, reason: 'invalid CI_PIN' };
  try {
    await githubRest(token, 'POST', '/repos/JovieInc/ci/dispatches', {
      event_type: 'ci-pin-bump',
      client_payload: { consumer: consumerRepo.split('/')[1], pinned },
    });
    return { dispatched: true };
  } catch (e) {
    return { dispatched: false, reason: e.message };
  }
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) {
    console.error('pin-bump-health: GITHUB_REPOSITORY required');
    process.exitCode = 2;
    return;
  }
  try {
    const r = await evaluateBumpPrHealth(repo);
    if (!r.ok) {
      console.error(`pin-bump-health: ${r.reason}`);
      process.exitCode = 1;
      return;
    }
    console.log(`pin-bump-health: ok (${r.openBumps ?? 0} open bump PR(s))`);
  } catch (e) {
    console.error(`pin-bump-health could not be evaluated: ${e.message}`);
    process.exitCode = 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
