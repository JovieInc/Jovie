#!/usr/bin/env node
// api-budget: github-actions-token 10/hr - planned ten failed main Visual completions/hour, one exact-attempt read each; no retries or polling
// This admits a refresh notification, never a component PASS or completeness claim.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  acceptStoryReceipts,
  STORY_EVIDENCE_SCHEMA,
} from './component-evidence.mjs';
import { componentRenderBindings } from './component-render-closure.mjs';
import {
  RENDER_INPUT_SCHEMA_V2,
  renderBindingProblem,
  renderReceiptCurrent,
  snapshotRenderInputs,
} from './component-render-inputs.mjs';
import { allComponentPaths } from './component-story-receipts.mjs';

const WORKFLOW = '.github/workflows/visual-a11y.yml';
const WORKFLOW_NAME = 'Visual & A11y Tests';
const CHILD_NAME = 'Component Story Evidence';
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const requireProof = (condition, reason) => {
  if (!condition) throw new Error(reason);
};

export async function verifiedStoryCacheKey(
  { repository, ref, eventName, event },
  api
) {
  const run = event?.workflow_run;
  requireProof(
    repository === 'JovieInc/Jovie' &&
      ref === 'refs/heads/main' &&
      eventName === 'workflow_run' &&
      event?.repository?.full_name === repository &&
      positiveId(event.repository.id) &&
      run?.repository?.id === event.repository.id &&
      run.repository.full_name === repository &&
      run.head_repository?.id === event.repository.id &&
      run.head_repository.full_name === repository &&
      run.head_branch === 'main' &&
      /^[0-9a-f]{40}$/.test(run.head_sha ?? '') &&
      positiveId(run.id) &&
      positiveId(run.run_attempt) &&
      positiveId(run.workflow_id) &&
      run.path === WORKFLOW &&
      run.name === WORKFLOW_NAME &&
      run.status === 'completed' &&
      run.conclusion === 'failure' &&
      ['push', 'workflow_dispatch', 'workflow_run'].includes(run.event),
    'untrusted failed story workflow completion'
  );
  // Refuse truncated listings. An unseen page could contain a duplicate child.
  const listing = await api(
    `repos/${repository}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
  );
  const jobs = listing?.jobs;
  requireProof(
    Array.isArray(jobs) &&
      jobs.length > 0 &&
      jobs.length <= 100 &&
      listing.total_count === jobs.length &&
      new Set(jobs.map(job => job?.id)).size === jobs.length &&
      jobs.every(
        job =>
          positiveId(job?.id) &&
          job.run_id === run.id &&
          job.run_attempt === run.run_attempt &&
          job.head_sha === run.head_sha &&
          job.head_branch === 'main'
      ),
    'incomplete or mismatched exact-attempt job listing'
  );
  const children = jobs.filter(job => job.name === CHILD_NAME);
  const attempt = `run ${run.id} attempt ${run.run_attempt}`;
  requireProof(
    children.length === 1,
    `${attempt}: expected one canonical story child, found ${children.length}.`
  );
  const [child] = children;
  if (child.status !== 'completed' || child.conclusion !== 'success') {
    const failed = jobs.find(
      job =>
        job.conclusion === 'failure' &&
        (job.name === 'Plan Story Evidence' ||
          /^Capture Story Evidence \(\d+\/\d+\)$/.test(job.name))
    );
    const reason = failed ? ` ${failed.name} failed (job ${failed.id}).` : '';
    throw new Error(
      `${attempt}: canonical story child ${child.id} was ${child.status}/${child.conclusion}.${reason}`
    );
  }
  return `component-story-evidence-${run.id}-${run.run_attempt}`;
}

/**
 * Why a capture receipt fails its currency check, for the failure message.
 * The classes separate a capture bound to an older commit (the checkout
 * moved past the capture; the admission red is the designed visible
 * rejection) from an unusable receipt (invalid and needs a producer fix).
 */
function captureBindingProblem(receipt, sourceHash, expected) {
  if (receipt?.schema !== STORY_EVIDENCE_SCHEMA)
    return `receipt schema is ${receipt?.schema ?? 'missing'}, expected ${STORY_EVIDENCE_SCHEMA}`;
  if (receipt.sourceHash !== sourceHash)
    return 'the captured component source changed since the capture (source hash mismatch; the capture is bound to an older commit than the checkout)';
  const bindingProblem = renderBindingProblem(receipt.renderInputs);
  if (bindingProblem)
    return `captured render binding unusable: ${bindingProblem}`;
  if (!expected || renderBindingProblem(expected))
    return `current render inputs unavailable: ${
      expected ? renderBindingProblem(expected) : 'no binding'
    }`;
  if (receipt.renderInputs.schema !== expected.schema)
    return `captured binding schema ${receipt.renderInputs.schema} does not match current ${expected.schema}`;
  if (receipt.renderInputs.digest !== expected.digest)
    return 'the captured render inputs changed since the capture (digest mismatch; the capture is bound to an older commit than the checkout)';
  return 'receipt does not match the checkout';
}

/** Reject a stale notification before it can replace a current certificate. */
export function requireCurrentStoryCache(root, directory) {
  const checkout = realpathSync(root);
  /** @type {any} */
  let snapshot = null;
  /** @type {Map<string, any> | null} */
  let closures = null;
  const expectedFor = (path, receipt) => {
    if (receipt?.renderInputs?.schema === RENDER_INPUT_SCHEMA_V2) {
      if (!closures) {
        const result = componentRenderBindings(root, allComponentPaths(root));
        requireProof(!result.problem, 'current render closure unavailable');
        closures = result.bindings;
      }
      return closures.get(path) ?? null;
    }
    snapshot ??= snapshotRenderInputs(root);
    requireProof(
      !snapshot.problem && snapshot.binding,
      'current render inputs unavailable'
    );
    return snapshot.binding;
  };
  let cohort;
  for (const kind of ['visual', 'a11y']) {
    const records = JSON.parse(
      readFileSync(join(directory, `${kind}.json`), 'utf8')
    ).components;
    requireProof(
      records && typeof records === 'object' && !Array.isArray(records),
      'invalid capture component records'
    );
    const paths = Object.keys(records).sort();
    requireProof(
      paths.length > 0 && (!cohort || JSON.stringify(paths) === cohort),
      'missing or inconsistent capture component records'
    );
    cohort = JSON.stringify(paths);
    const accepted = acceptStoryReceipts(records);
    requireProof(accepted.rejected.length === 0, 'rejected capture receipt');
    for (const path of paths) {
      const file = resolve(root, path);
      const within = relative(checkout, realpathSync(file));
      requireProof(
        !isAbsolute(path) &&
          relative(resolve(root), file) === path &&
          within &&
          within !== '..' &&
          !within.startsWith('../') &&
          !isAbsolute(within),
        'capture component outside checkout'
      );
      const receipt = accepted.components[path];
      const sourceHash = createHash('sha256')
        .update(readFileSync(file))
        .digest('hex');
      const current =
        receipt.schema === STORY_EVIDENCE_SCHEMA &&
        renderReceiptCurrent(receipt, sourceHash, expectedFor(path, receipt));
      requireProof(
        current,
        `stale or invalid capture source/render binding for ${path}: ${captureBindingProblem(receipt, sourceHash, expectedFor(path, receipt))}`
      );
    }
  }
}

async function main() {
  if (process.argv[2] === '--require-current-cache') {
    requireCurrentStoryCache(process.cwd(), process.env.STORY_CACHE_DIR);
    console.log(
      'The exact capture already matches this checkout. Reusing its verified receipts for certification.'
    );
    return;
  }
  const { runGh } = await import('../../packages/api-client/gh.ts');
  const cacheKey = await verifiedStoryCacheKey(
    {
      repository: process.env.GITHUB_REPOSITORY,
      ref: process.env.GITHUB_REF,
      eventName: process.env.GITHUB_EVENT_NAME,
      event: JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')),
    },
    async route => {
      const result = await runGh(['api', route], {
        priority: 'report',
        maxAttempts: 1,
        maxWaitMs: 0,
      });
      if (result.code !== 0) {
        process.exitCode = result.code;
        throw new Error('canonical story child API proof unavailable');
      }
      return JSON.parse(result.stdout);
    }
  );
  console.log(
    `Component Story Evidence succeeded. Checking the exact cache ${cacheKey}.`
  );
  appendFileSync(process.env.GITHUB_OUTPUT, `cache-key=${cacheKey}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(error => {
    console.error(
      `::error::${error.message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`
    );
    process.exitCode ||= 1;
  });
