#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  IN_FLIGHT_RUN_STATUSES,
  SUPERSEDE_DEFER_REASONS,
} from './assert-live-production-bind-constants.mjs';
import {
  prodDeployPausedSkipFromEnv,
  writeProdDeployPausedSkipBindResult,
} from './prod-deploy-paused-env.mjs';
import { command } from './staging-release-source.mjs';

export { IN_FLIGHT_RUN_STATUSES, SUPERSEDE_DEFER_REASONS };

export const PRODUCTION_BUILD_INFO_URL = 'https://jov.ie/api/health/build-info';
export const SHA_PATTERN = /^[0-9a-f]{40}$/;
export const LIVE_BIND_FETCH_TIMEOUT_MS = 15_000;

export const LIVE_BIND_REASONS = Object.freeze({
  liveBoundToMain: 'live_bound_to_main',
  skipSuccessUnbound: 'skip_success_unbound',
  invalidMainSha: 'invalid_main_sha',
  invalidLiveSha: 'invalid_live_sha',
  liveBuildInfoUnreadable: 'live_build_info_unreadable',
});

function exactSha(value) {
  return typeof value === 'string' && SHA_PATTERN.test(value) ? value : null;
}

export function classifyLiveProductionBind({ liveSha, mainSha }) {
  const currentMain = exactSha(mainSha);
  if (!currentMain) {
    return {
      bound: false,
      reason: LIVE_BIND_REASONS.invalidMainSha,
      liveSha: exactSha(liveSha),
      mainSha: typeof mainSha === 'string' ? mainSha : null,
    };
  }

  const live = exactSha(liveSha);
  if (!live) {
    return {
      bound: false,
      reason: LIVE_BIND_REASONS.invalidLiveSha,
      liveSha: typeof liveSha === 'string' ? liveSha : null,
      mainSha: currentMain,
    };
  }

  if (live === currentMain) {
    return {
      bound: true,
      reason: LIVE_BIND_REASONS.liveBoundToMain,
      liveSha: live,
      mainSha: currentMain,
    };
  }

  return {
    bound: false,
    reason: LIVE_BIND_REASONS.skipSuccessUnbound,
    liveSha: live,
    mainSha: currentMain,
  };
}

export async function fetchLiveCommitSha({
  fetchImpl = fetch,
  timeoutMs = LIVE_BIND_FETCH_TIMEOUT_MS,
  url = PRODUCTION_BUILD_INFO_URL,
} = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      signal: controller.signal,
    });
    if (!response?.ok) {
      throw new Error(
        `Live production build-info failed: HTTP ${response?.status ?? 'unknown'}`
      );
    }
    const payload = await response.json();
    const liveSha = exactSha(payload?.commitSha);
    if (!liveSha) {
      throw new Error('Live production build-info omitted an exact commitSha.');
    }
    return liveSha;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        `Live production build-info timed out after ${timeoutMs}ms`
      );
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timeout);
  }
}

function parseArgs(argv) {
  const args = {
    fixture: null,
    liveSha: null,
    mainSha: process.env.MAIN_SHA ?? '',
    url: process.env.PRODUCTION_BUILD_INFO_URL || PRODUCTION_BUILD_INFO_URL,
    allowInFlightSupersede: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === '--fixture' && value) {
      args.fixture = value;
      index += 1;
    } else if (flag === '--main-sha' && value) {
      args.mainSha = value;
      index += 1;
    } else if (flag === '--live-sha' && value) {
      args.liveSha = value;
      index += 1;
    } else if (flag === '--build-info-url' && value) {
      args.url = value;
      index += 1;
    } else if (flag === '--allow-in-flight-supersede') {
      args.allowInFlightSupersede = true;
    }
  }

  return args;
}

function loadFixture(path) {
  const fixture = JSON.parse(readFileSync(path, 'utf8'));
  return {
    liveSha: exactSha(fixture?.live?.commitSha) ?? exactSha(fixture?.liveSha),
    mainSha: exactSha(fixture?.mainSha) ?? exactSha(fixture?.originMainSha),
  };
}

/**
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   liveSha?: string | null,
 *   mainSha?: string | null,
 *   timeoutMs?: number,
 *   url?: string,
 * }} [options]
 */
export async function assertLiveProductionBind({
  fetchImpl = fetch,
  liveSha = null,
  mainSha,
  timeoutMs = LIVE_BIND_FETCH_TIMEOUT_MS,
  url = PRODUCTION_BUILD_INFO_URL,
} = {}) {
  const currentMain = exactSha(mainSha);
  if (!currentMain) {
    return classifyLiveProductionBind({ liveSha, mainSha });
  }

  if (liveSha != null) {
    return classifyLiveProductionBind({ liveSha, mainSha: currentMain });
  }

  try {
    const observed = await fetchLiveCommitSha({ fetchImpl, timeoutMs, url });
    return classifyLiveProductionBind({
      liveSha: observed,
      mainSha: currentMain,
    });
  } catch (error) {
    return {
      bound: false,
      reason: LIVE_BIND_REASONS.liveBuildInfoUnreadable,
      liveSha: null,
      mainSha: currentMain,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const GITHUB_API_BASE_URL = 'https://api.github.com';
export const CONTROLLER_WORKFLOW_PATH = 'production-controller.yml';

/**
 * When a generation is superseded before marker preservation, live jov.ie
 * legitimately lags origin/main while a newer controller generation in the
 * same forward lineage is still proving the bind. Main can advance again
 * before that generation starts, so it need not target the latest main.
 * Deferring is non-mutating (finalize only runs for is_current or
 * canonical_verified runs), so an in-flight superseding run is a safe
 * skip-success owner. Any other state
 * keeps the fail-closed posture (JOV-5458): nothing owns the bind proof, so
 * the run must stay red.
 *
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   mainSha?: string | null,
 *   liveSha?: string | null,
 *   expectedSha?: string | null,
 *   repo?: string,
 *   excludeRunId?: string | number | null,
 *   token?: string,
 *   apiBaseUrl?: string,
 *   workflowPath?: string,
 * }} [options]
 */
export async function deferToInFlightSupersede({
  fetchImpl = fetch,
  mainSha,
  liveSha,
  expectedSha = process.env.EXPECTED_SHA ?? '',
  repo = process.env.GITHUB_REPOSITORY ?? '',
  excludeRunId = process.env.GITHUB_RUN_ID ?? '',
  token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? '',
  apiBaseUrl = GITHUB_API_BASE_URL,
  workflowPath = CONTROLLER_WORKFLOW_PATH,
} = {}) {
  const currentMain = exactSha(mainSha);
  const live = exactSha(liveSha);
  const expected = exactSha(expectedSha);
  const currentRunId = Number(excludeRunId);
  if (
    !currentMain ||
    !live ||
    !expected ||
    !REPO_PATTERN.test(repo) ||
    !Number.isSafeInteger(currentRunId) ||
    currentRunId <= 0
  ) {
    return {
      deferred: false,
      reason: SUPERSEDE_DEFER_REASONS.inFlightCheckUnavailable,
    };
  }

  try {
    // One deadline bounds all network reads and native artifact decoding.
    const deadline = Date.now() + LIVE_BIND_FETCH_TIMEOUT_MS;
    const signal = AbortSignal.timeout(LIVE_BIND_FETCH_TIMEOUT_MS);
    const api = async (path, archive = false) => {
      const response = await fetchImpl(`${apiBaseUrl}/repos/${repo}/${path}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      });
      if (!response?.ok) {
        throw new Error(
          `Production Controller evidence failed: HTTP ${response?.status ?? 'unknown'}`
        );
      }
      return archive
        ? Buffer.from(await response.arrayBuffer())
        : response.json();
    };
    const payload = await api(
      `actions/workflows/${workflowPath}/runs?branch=main&event=workflow_run&per_page=30`
    );
    if (!Array.isArray(payload?.workflow_runs)) {
      throw new Error('Production Controller run listing is malformed.');
    }
    const comparisons = new Map();
    let stagingRuns;
    let currentRun;
    const ancestor = async (base, head) => {
      if (base === head) return true;
      const range = `${base}...${head}`;
      if (!comparisons.has(range)) {
        const comparison = await api(`compare/${range}`);
        comparisons.set(range, comparison?.status === 'ahead');
      }
      return comparisons.get(range);
    };
    for (const run of payload.workflow_runs) {
      if (
        !Number.isSafeInteger(run?.id) ||
        run.id <= 0 ||
        run.id === currentRunId ||
        run.head_branch !== 'main' ||
        run.event !== 'workflow_run' ||
        !IN_FLIGHT_RUN_STATUSES.includes(run.status)
      ) {
        continue;
      }
      // A retry rejoins the FIFO with its original ID. Require proof that
      // its new attempt started after this attempt; older initial runs stay out.
      if (run.id < currentRunId) {
        if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt <= 1)
          continue;
        currentRun ??= await api(`actions/runs/${currentRunId}`);
        const currentStart = Date.parse(currentRun.run_started_at);
        const retryStart = Date.parse(run.run_started_at);
        if (
          currentRun.id !== currentRunId ||
          currentRun.status !== 'in_progress' ||
          !Number.isFinite(currentStart) ||
          !Number.isFinite(retryStart) ||
          retryStart <= currentStart
        )
          continue;
      }
      // workflow_run head_sha is the policy checkout. The existing run-name
      // contract identifies the release SHA carried from the staging receipt.
      const source =
        typeof run.display_title === 'string'
          ? run.display_title.match(
              /^Production Controller ([0-9a-f]{40}) from CI ([1-9][0-9]*) attempt ([1-9][0-9]*)$/
            )
          : null;
      const generation = source?.[1];
      if (
        !generation ||
        generation === expected ||
        !(await ancestor(live, currentMain)) ||
        !(await ancestor(expected, generation)) ||
        !(await ancestor(generation, currentMain))
      ) {
        continue;
      }
      // Pending controllers also exist for superseded staging completions.
      // Such a run skips release-source and cannot own the live-bind proof.
      stagingRuns ??= await api(
        'actions/workflows/staging-controller.yml/runs?branch=main&event=workflow_run&per_page=50'
      );
      const stages = stagingRuns.workflow_runs?.filter(
        stage =>
          stage.display_title ===
          run.display_title.slice('Production Controller '.length)
      );
      if (!Array.isArray(stages) || stages.length !== 1) continue;
      const stage = stages[0];
      const completedAt = Date.parse(stage.updated_at);
      const queuedAt = Date.parse(run.created_at);
      if (
        !Number.isSafeInteger(stage.id) ||
        stage.id <= 0 ||
        !Number.isSafeInteger(stage.run_attempt) ||
        stage.run_attempt <= 0 ||
        stage.head_branch !== 'main' ||
        stage.event !== 'workflow_run' ||
        stage.status !== 'completed' ||
        stage.conclusion !== 'success' ||
        !Number.isFinite(completedAt) ||
        !Number.isFinite(queuedAt) ||
        completedAt > queuedAt
      )
        continue;
      const listing = await api(
        `actions/runs/${stage.id}/artifacts?per_page=100`
      );
      if (
        !Array.isArray(listing.artifacts) ||
        listing.total_count !== listing.artifacts.length
      )
        continue;
      const artifacts = listing.artifacts.filter(
        a =>
          a.name === `staging-completion-${stage.run_attempt}` &&
          a.expired === false &&
          a.workflow_run?.id === stage.id &&
          Number.isSafeInteger(a.id) &&
          a.id > 0
      );
      if (artifacts.length !== 1) continue;
      const bytes = await api(`actions/artifacts/${artifacts[0].id}/zip`, true);
      if (bytes.length > 64 * 1024)
        throw new Error('Oversized staging completion');
      signal.throwIfAborted();
      const directory = mkdtempSync(join(tmpdir(), 'live-bind-completion-'));
      let completion;
      try {
        const zip = join(directory, 'completion.zip');
        writeFileSync(zip, bytes);
        // Reuse the established native data-entry reader; never extract code.
        completion = JSON.parse(
          command(['unzip', '-p', zip, 'staging-completion.json'], {
            timeout: Math.max(1, deadline - Date.now()),
            maxBuffer: 64 * 1024,
          })
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
      if (Date.now() >= deadline)
        throw new Error('Staging completion deadline exceeded');
      if (
        completion.schema !== 'jovie-staging-completion/v1' ||
        completion.terminal !== true ||
        completion.repository !== repo ||
        completion.sha !== generation ||
        completion.controllerRunId !== String(stage.id) ||
        completion.controllerRunAttempt !== String(stage.run_attempt) ||
        completion.sourceCiRunId !== source?.[2] ||
        completion.sourceCiRunAttempt !== source?.[3] ||
        !['deployed', 'not_applicable'].includes(completion.outcome)
      )
        continue;
      return {
        deferred: true,
        reason: SUPERSEDE_DEFER_REASONS.supersedingRunInFlight,
        runIds: [run.id],
      };
    }
    return {
      deferred: false,
      reason: SUPERSEDE_DEFER_REASONS.noSupersedingRunInFlight,
    };
  } catch (error) {
    return {
      deferred: false,
      reason: SUPERSEDE_DEFER_REASONS.inFlightCheckFailed,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

function failUnbound(result) {
  const live = result.liveSha ?? '<unreadable>';
  const main = result.mainSha ?? '<invalid>';
  const detail = result.detail ? ` (${result.detail})` : '';
  console.error(
    `::error::Skip-promote / superseded generation cannot succeed while live jov.ie commitSha ${live} ≠ origin/main ${main} [${result.reason}]${detail}`
  );
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exit(1);
}

async function main() {
  if (prodDeployPausedSkipFromEnv(process.env)) {
    console.log('Prod deploy pause skip; live jov.ie build-info HTTP omitted.');
    writeProdDeployPausedSkipBindResult();
    return;
  }
  const args = parseArgs(process.argv.slice(2));
  const fromFixture = args.fixture ? loadFixture(args.fixture) : null;
  const result = await assertLiveProductionBind({
    liveSha: fromFixture?.liveSha ?? args.liveSha,
    mainSha: fromFixture?.mainSha ?? args.mainSha,
    url: args.url,
  });
  if (!result.bound) {
    if (
      args.allowInFlightSupersede &&
      result.reason === LIVE_BIND_REASONS.skipSuccessUnbound
    ) {
      const deferral = await deferToInFlightSupersede({
        liveSha: result.liveSha,
        mainSha: result.mainSha,
      });
      if (deferral.deferred) {
        console.log(
          `Live jov.ie lags origin/main ${result.mainSha} but superseding Production Controller run(s) ${(deferral.runIds ?? []).join(', ')} own the bind proof; superseded generation exits non-mutating.`
        );
        process.stdout.write(
          `${JSON.stringify({ ...result, deferred: true, deferral })}\n`
        );
        return;
      }
      console.error(
        `::warning::No superseding Production Controller run owns the live bind for ${result.mainSha} (${deferral.reason}${
          deferral.detail ? `: ${deferral.detail}` : ''
        }).`
      );
    }
    failUnbound(result);
  }
  console.log(
    `Live production is bound to origin/main ${result.mainSha}; skip-success is non-mutating.`
  );
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    console.error(
      `::error::Live production bind check crashed: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    process.exit(1);
  });
}
