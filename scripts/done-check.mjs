#!/usr/bin/env node
/**
 * Done means seen working on production (Tim 2026-11-22). An agent or task may
 * report done, or propose done, only when this check passes for its PR:
 *
 *   1. merged:     the PR is merged.
 *   2. deployed:   the build jov.ie serves (/api/health/build-info) contains the merge.
 *   3. outcome:    a Post-Deploy Probes run on a build containing the merge concluded
 *                  success (golden-path certification and core outcome checks on
 *                  production, scripts/prod-cert.mjs).
 *   4. screenshot: that run kept production screenshots (pen-golden-path-pairs), or
 *                  the agent passes its own production capture with --screenshot.
 *
 *   pnpm done:check --pr 123 [--screenshot prod.png] [--json]
 *
 * Exit 0 done, 1 not done (reasons printed), 75 unknown (a read failed; never done).
 * Production and GitHub are read-only. A passing verdict records a local
 * lifecycle event when JOVIE_THREAD_LIFECYCLE_DIR names the shared spool.
 *
 * api-budget: github-app-core 350/hr - at most 133 reads per check (30 runs, 40 bounded ledger downloads, and targeted jobs/compares)
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runGh } from '../packages/api-client/gh.ts';
import {
  recordProbeAttempt,
  validateProbeReservation,
} from './lib/postdeploy-probe-admission.mjs';
import { persistThreadLifecycleEvent } from './lib/thread-lifecycle-events.mjs';
import { createGitHubTransport } from './postdeploy-probe-admission.mjs';

export const REPO = 'JovieInc/Jovie';
export const ORIGIN = 'https://jov.ie';
export const PROBES_WORKFLOW = 'postdeploy-probes.yml';
export const SCREENSHOT_ARTIFACT = /^pen-golden-path-pairs-\d+$/;
const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPEG = [0xff, 0xd8, 0xff];
const RUN_PAGE = 30;
const PROBE_RECEIPT =
  /^postdeploy-probe-outcomes-[a-f0-9]{64}(?:-attempt-([1-9][0-9]*))?$/u;
const positiveId = value => Number.isSafeInteger(value) && value > 0;

/** Read the immutable reservation and reconstruct the observed outcome from the exact attempt. */
async function probeEvidence(run, gh, readLedger) {
  const endpoint = `/repos/${REPO}/actions/runs/${run.id}`;
  const { artifacts, total_count } = await gh(
    `${endpoint}/artifacts?per_page=100`
  );
  if (
    !Array.isArray(artifacts) ||
    artifacts.length !== total_count ||
    total_count > 100
  )
    throw new Error('incomplete artifact list');

  let reservation;
  for (const artifact of artifacts) {
    const match = PROBE_RECEIPT.exec(artifact.name);
    if (
      !match ||
      artifact.expired ||
      (match[1] && Number(match[1]) !== run.run_attempt)
    )
      continue;
    if (!positiveId(artifact.id) || artifact.workflow_run?.id !== run.id)
      throw new Error('probe receipt artifact does not match its run');
    const ledger = await readLedger(REPO, artifact.id);
    const entry = ledger?.attempts?.[0];
    if (!positiveId(entry?.runAttempt))
      throw new Error('probe receipt has no valid attempt');
    if (!match[1] && entry.runAttempt < run.run_attempt) continue;
    if (entry.runAttempt !== run.run_attempt || reservation)
      throw new Error('ambiguous or mismatched probe receipt attempt');
    reservation = { ...artifact, ledger };
  }
  if (!reservation) return null;

  const context = {
    repository: REPO,
    workflowPath: `.github/workflows/${PROBES_WORKFLOW}`,
    workflowSha: run.head_sha,
    runId: run.id,
    runAttempt: run.run_attempt,
    mode: run.event === 'workflow_dispatch' ? 'manual' : 'automatic',
    target: reservation.ledger.target,
  };
  const jobs = await gh(
    `${endpoint}/attempts/${run.run_attempt}/jobs?per_page=100`
  );
  if (
    !validateProbeReservation(context, {
      ...reservation,
      proofs: [{ complete: true, run, jobs }],
    })
  )
    throw new Error('probe receipt or exact attempt jobs do not match the run');

  return {
    target: context.target,
    outcome: recordProbeAttempt(context, jobs).attempts[0].status,
    artifacts,
  };
}

/** @param {string} path */
export function screenshotFile(path) {
  if (!path || !existsSync(path) || !statSync(path).isFile()) return false;
  const head = [...readFileSync(path).subarray(0, 4)];
  return (
    PNG.every((byte, i) => head[i] === byte) ||
    JPEG.every((byte, i) => head[i] === byte)
  );
}

/** True when `sha` is `merge` or a descendant of it. */
async function contains(gh, merge, sha) {
  if (merge === sha) return true;
  const compare = await gh(`/repos/${REPO}/compare/${merge}...${sha}`);
  return compare.status === 'ahead' || compare.status === 'identical';
}

/**
 * @param {{ pr: number, screenshot?: string }} input
 * @param {{ gh: (path: string) => Promise<any>, served: () => Promise<{ sha: string }>, readLedger?: (repository: string, artifactId: number) => any, lifecycleDir?: string }} deps
 */
export async function doneCheck(
  { pr, screenshot },
  { gh, served, readLedger = createGitHubTransport().getLedger, lifecycleDir }
) {
  const reasons = [];
  /**
   * @type {{ pr: number, merged: boolean, deployed: boolean, outcome: boolean,
   *   screenshot: boolean, reasons: string[], status?: string, probeRun?: string,
   *   screenshotUrl?: string, screenshotFile?: string, mergeSha?: string,
   *   servedSha?: string, probeTarget?: { sha: string, deploymentId: string, origin: string } }}
   */
  const verdict = {
    pr,
    merged: false,
    deployed: false,
    outcome: false,
    screenshot: false,
    reasons,
  };
  let pull;
  try {
    pull = await gh(`/repos/${REPO}/pulls/${pr}`);
  } catch (error) {
    return {
      ...verdict,
      status: 'unknown',
      reasons: [`pr unreadable: ${error.message}`],
    };
  }
  if (!pull.merged_at || !/^[0-9a-f]{40}$/.test(pull.merge_commit_sha ?? '')) {
    reasons.push('not merged');
    return { ...verdict, status: 'not-done' };
  }
  verdict.merged = true;
  verdict.mergeSha = pull.merge_commit_sha;
  try {
    const build = await served();
    verdict.servedSha = build.sha;
    verdict.deployed = await contains(gh, pull.merge_commit_sha, build.sha);
  } catch (error) {
    return {
      ...verdict,
      status: 'unknown',
      reasons: [`production build unreadable: ${error.message}`],
    };
  }
  if (!verdict.deployed)
    reasons.push(
      `production serves ${verdict.servedSha.slice(0, 12)}, which does not contain the merge yet`
    );
  let runs;
  try {
    const listed = await gh(
      `/repos/${REPO}/actions/workflows/${PROBES_WORKFLOW}/runs?branch=main&status=completed&created=%3E%3D${encodeURIComponent(pull.merged_at)}&per_page=${RUN_PAGE}`
    );
    runs = (listed.workflow_runs ?? []).slice(0, RUN_PAGE);
  } catch (error) {
    return {
      ...verdict,
      status: 'unknown',
      reasons: [...reasons, `probe runs unreadable: ${error.message}`],
    };
  }
  let matched = false;
  for (const candidate of runs) {
    try {
      if (
        !positiveId(candidate.id) ||
        !positiveId(candidate.run_attempt) ||
        candidate.status !== 'completed'
      )
        throw new Error('invalid completed probe run metadata');
      const evidence = await probeEvidence(candidate, gh, readLedger);
      if (
        !evidence ||
        !(await contains(gh, pull.merge_commit_sha, evidence.target.sha))
      )
        continue;

      const { sha, deploymentId, origin } = evidence.target;
      matched = true;
      verdict.probeRun = candidate.html_url;
      verdict.probeTarget = { sha, deploymentId, origin };
      verdict.outcome =
        candidate.conclusion === 'success' && evidence.outcome === 'passed';
      if (candidate.conclusion !== 'success')
        reasons.push(
          `Post-Deploy Probes on a build with the merge concluded ${candidate.conclusion}: ${candidate.html_url}`
        );
      else if (!verdict.outcome)
        reasons.push(
          `Post-Deploy Probes did not prove a pass for this attempt: ${candidate.html_url}`
        );
      const shot = evidence.artifacts.find(
        item =>
          SCREENSHOT_ARTIFACT.test(item.name) &&
          !item.expired &&
          item.size_in_bytes > 0
      );
      if (shot) {
        verdict.screenshot = true;
        verdict.screenshotUrl = `${candidate.html_url}/artifacts/${shot.id}`;
      }
      break;
    } catch (error) {
      return {
        ...verdict,
        status: 'unknown',
        reasons: [
          ...reasons,
          `probe evidence unreadable for run ${candidate.id}: ${error.message}`,
        ],
      };
    }
  }
  if (!matched)
    reasons.push(
      'no Post-Deploy Probes run with verified target evidence has covered the merge yet'
    );
  if (screenshot) {
    if (screenshotFile(screenshot)) {
      verdict.screenshot = true;
      verdict.screenshotFile = screenshot;
    } else {
      reasons.push(`--screenshot ${screenshot} is not a PNG or JPEG file`);
    }
  }
  if (!verdict.screenshot)
    reasons.push(
      'no production screenshot: attach one with --screenshot or wait for a probe run that keeps them'
    );
  const done =
    verdict.merged && verdict.deployed && verdict.outcome && verdict.screenshot;
  if (done && lifecycleDir) {
    const result = await persistThreadLifecycleEvent(
      {
        schema: 'jovie-thread-lifecycle-pr-receipt/v1',
        receiptKey: `done-check:${pr}:${verdict.mergeSha}`,
        observedAt: new Date().toISOString(),
        event: { event: 'done', branch: pull.head?.ref, pr },
      },
      lifecycleDir
    );
    if (result.status === 'unmapped') {
      console.error(`done:check: PR #${pr} has no thread identity`);
    }
  }
  return { ...verdict, status: done ? 'done' : 'not-done' };
}

/** GitHub reads go through the shared client (quota ledger, retries, credentials). */
export function githubReader(run = runGh) {
  return async (/** @type {string} */ path) => {
    const result = await run(['api', path], { priority: 'report' });
    if (result.code !== 0)
      throw new Error(
        `GitHub read failed (exit ${result.code}) for ${path.split('?')[0]}`
      );
    return JSON.parse(result.stdout);
  };
}

export async function servedBuild(fetchImpl = fetch) {
  const response = await fetchImpl(new URL('/api/health/build-info', ORIGIN));
  if (response.status !== 200)
    throw new Error(`build-info HTTP ${response.status}`);
  const json = await response.json();
  if (!/^[0-9a-f]{40}$/.test(json.commitSha ?? ''))
    throw new Error('build-info has no commit sha');
  return { sha: json.commitSha };
}

async function main() {
  const { values } = parseArgs({
    options: {
      pr: { type: 'string' },
      screenshot: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  const pr = Number(values.pr);
  if (!Number.isInteger(pr) || pr <= 0) {
    console.error(
      'usage: pnpm done:check --pr <number> [--screenshot prod.png] [--json]'
    );
    process.exit(2);
  }
  const verdict = await doneCheck(
    { pr, screenshot: values.screenshot },
    {
      gh: githubReader(),
      served: () => servedBuild(),
      lifecycleDir: process.env.JOVIE_THREAD_LIFECYCLE_DIR,
    }
  );
  if (values.json) console.log(JSON.stringify(verdict, null, 2));
  else {
    console.log(`PR #${pr}: ${verdict.status}`);
    for (const key of ['merged', 'deployed', 'outcome', 'screenshot'])
      console.log(`  ${verdict[key] ? 'ok ' : 'no '} ${key}`);
    for (const reason of verdict.reasons) console.log(`  - ${reason}`);
    if (verdict.probeRun) console.log(`  probe run: ${verdict.probeRun}`);
    if (verdict.probeTarget) {
      const { sha, deploymentId, origin } = verdict.probeTarget;
      console.log(`  probe target: ${sha} ${deploymentId} ${origin}`);
    }
    if (verdict.screenshotUrl)
      console.log(`  screenshots: ${verdict.screenshotUrl}`);
  }
  process.exit(
    verdict.status === 'done' ? 0 : verdict.status === 'unknown' ? 75 : 1
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
