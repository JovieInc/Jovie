import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ApiError, EX_TEMPFAIL } from '../../packages/api-client/client.ts';
import {
  createGitHubActionsClient,
  githubCliToken,
  githubRemote,
  isActionsQuotaDeferred,
} from '../../packages/api-client/github-actions.ts';
import {
  ACTIONS_TRANSPORT_DEFERRED_EXIT,
  evidenceMatches,
} from './prepush-offload.mjs';

const WORKFLOW = 'workflows/preflight-remote.yml';
const ARTIFACT = 'preflight-evidence';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const validId = id => Number.isSafeInteger(id) && id > 0;
const isApiTransportFailure = error =>
  error instanceof ApiError && error.failure === 'transient';
const gitTransportFailure =
  /\b(?:(?:HTTP |returned error: )(?:502|503|504)|could not resolve host|connection (?:timed out|reset|refused)|unexpected disconnect|remote end hung up unexpectedly)\b/i;

export function scratchRef(sha) {
  return `refs/preflight/${sha}`;
}

function readEvidence(zip) {
  if (!zip) return null;
  const dir = mkdtempSync(path.join(tmpdir(), 'preflight-ev-'));
  try {
    const file = path.join(dir, 'receipt.zip');
    writeFileSync(file, zip, { mode: 0o600 });
    const result = spawnSync('unzip', ['-p', file, 'evidence.json'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024,
      timeout: 5_000,
    });
    return result.status === 0 ? JSON.parse(result.stdout) : null;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function discoverRun({ client, sha, dispatchedAt, now, sleep }) {
  const query = new URLSearchParams({
    event: 'workflow_dispatch',
    branch: 'main',
    created: `>=${new Date(dispatchedAt - 1000).toISOString()}`,
    per_page: '30',
  });
  const deadline = now() + 120_000;
  for (const delay of [4_000, 8_000, 16_000, 30_000, 30_000, 30_000]) {
    if (now() + delay > deadline) break;
    await sleep(delay);
    const response = await client.request(`${WORKFLOW}/runs?${query}`);
    if (response.status !== 200) break;
    const run = response
      .json()
      ?.workflow_runs?.find(
        item => item.display_title === `preflight ${sha}` && validId(item.id)
      );
    if (run) return run;
  }
  return null;
}

export async function pushScratchRef({ git, sha, env, sleep = wait }) {
  const ref = scratchRef(sha);
  for (const delay of [0, 2000, 5000]) {
    if (delay) await sleep(delay);
    const read = git(['ls-remote', '--exit-code', '--refs', 'origin', ref], {
      timeout: 20_000,
    });
    if (read.status === 0)
      return read.stdout.trim() === `${sha}\t${ref}` ? 0 : 1;
    if (read.status !== 2) {
      if (
        read.error?.code === 'ETIMEDOUT' ||
        gitTransportFailure.test(read.stderr)
      )
        continue;
      return 1;
    }
    const pushed = git(['push', '--quiet', 'origin', `${sha}:${ref}`], {
      env,
      timeout: 30_000,
    });
    if (pushed.status === 0) return 0;
    if (
      pushed.error?.code !== 'ETIMEDOUT' &&
      !gitTransportFailure.test(pushed.stderr)
    )
      return 1;
  }
  return ACTIONS_TRANSPORT_DEFERRED_EXIT;
}

export async function verifyHostedPreflight({
  client,
  sha,
  tree,
  now = Date.now,
  sleep = wait,
  log = console.error,
}) {
  let id;
  const fail = reason => {
    log(`[preflight:actions] FAIL: ${reason}${id ? ` (run ${id})` : ''}`);
    return 1;
  };
  const transportDeferred = () => {
    log(
      `[preflight:actions] github-transport-deferred: could not verify the hosted gate${id ? ` (run ${id})` : ''}; not a code verdict`
    );
    return ACTIONS_TRANSPORT_DEFERRED_EXIT;
  };
  try {
    const dispatchedAt = now();
    let dispatch;
    try {
      dispatch = await client.request(`${WORKFLOW}/dispatches`, {
        body: { ref: 'main', inputs: { sha, tree }, return_run_details: true },
      });
    } catch (error) {
      if (!isApiTransportFailure(error)) throw error;
    }
    let run;
    if (dispatch?.status === 200) {
      id = dispatch.json()?.workflow_run_id;
    } else if (!dispatch || dispatch.status === 204) {
      run = await discoverRun({ client, sha, dispatchedAt, now, sleep });
      id = run?.id;
      if (!dispatch && !id) return transportDeferred();
    } else {
      return fail(`hosted dispatch refused (HTTP ${dispatch.status})`);
    }
    if (!validId(id)) return fail('no matching hosted run');
    log(`[preflight:actions] run ${id} on ${sha.slice(0, 9)} (hosted runner)`);
    const deadline = now() + 50 * 60_000;
    for (
      let delay = run ? 10_000 : 4_000;
      run?.status !== 'completed';
      delay = Math.min(delay * 2, 30_000)
    ) {
      if (now() + delay > deadline)
        return fail('hosted run did not complete before deadline');
      await sleep(delay);
      const response = await client.request(`runs/${id}`);
      if (response.status !== 200)
        return fail(`could not read hosted run (HTTP ${response.status})`);
      run = response.json();
      if (run?.id !== id) return fail('hosted run ID mismatch');
    }
    if (run.conclusion !== 'success')
      return fail(
        `hosted gate did not pass; inspect run ${id} for the failing check`
      );
    const response = await client.request(
      `runs/${id}/artifacts?name=${ARTIFACT}&per_page=2`
    );
    if (response.status !== 200)
      return fail(`could not list receipt (HTTP ${response.status})`);
    const { artifacts, total_count: count } = response.json();
    const artifact = artifacts?.[0];
    if (
      count !== 1 ||
      artifacts?.length !== 1 ||
      artifact.name !== ARTIFACT ||
      artifact.expired !== false ||
      !validId(artifact.id)
    )
      return fail('missing or ambiguous hosted receipt');
    const receipt = readEvidence(await client.downloadArtifact(artifact.id));
    if (!evidenceMatches(receipt, { sha, tree }))
      return fail('missing or invalid exact-commit receipt');
    log(`[preflight:actions] pass, evidence matches ${sha} / ${tree}`);
    return 0;
  } catch (error) {
    if (isActionsQuotaDeferred(error)) {
      const retry = Number.isFinite(error.retryAt)
        ? `; retry after ${new Date(error.retryAt).toISOString()}`
        : '';
      log(
        `[preflight:actions] github-quota-deferred: hosted receipt not verified within API wait budget${id ? ` (run ${id})` : ''}${retry}; not a code verdict`
      );
      return EX_TEMPFAIL;
    }
    if (isApiTransportFailure(error)) return transportDeferred();
    return fail('hosted response or receipt could not be verified');
  }
}

export async function runActions({ repo, sha, tree, log = console.error }) {
  const git = (args, opts = {}) =>
    spawnSync('git', args, { cwd: repo, encoding: 'utf8', ...opts });
  let remote;
  try {
    remote = githubRemote(git(['remote', 'get-url', 'origin']).stdout.trim());
  } catch {
    log('[preflight:actions] could not identify the origin repository');
    return 127;
  }
  const token = githubCliToken(remote.host, repo);
  if (!token) {
    log('[preflight:actions] no GitHub CLI credential for origin');
    return 127;
  }
  const client = createGitHubActionsClient({
    ...remote,
    token,
    onWait: ms =>
      log(
        `[preflight:actions] waiting ${Math.ceil(ms / 1000)}s for GitHub API admission`
      ),
  });
  const ref = scratchRef(sha);
  const env = { ...process.env, JOVIE_PREFLIGHT_SCRATCH_PUSH: '1' };
  const push = await pushScratchRef({ git, sha, env });
  if (push !== 0) {
    log(
      push === ACTIONS_TRANSPORT_DEFERRED_EXIT
        ? '[preflight:actions] github-transport-deferred: scratch ref transport unavailable after retries; not a code verdict'
        : '[preflight:actions] FAIL: could not publish the exact scratch ref'
    );
    return push;
  }
  try {
    return await verifyHostedPreflight({ client, sha, tree, log });
  } finally {
    git(['push', '--quiet', 'origin', `:${ref}`], {
      env,
      stdio: 'ignore',
      timeout: 20_000,
    });
  }
}
