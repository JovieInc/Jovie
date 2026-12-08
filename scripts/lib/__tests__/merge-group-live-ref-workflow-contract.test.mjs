import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { MERGE_GROUP_HEAVY_GATE_JOB_IDS } from '../merge-group-heavy-gate-jobs.mjs';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CI_WORKFLOW_PATH = resolve(REPO_ROOT, '.github/workflows/ci.yml');
const CI_WORKFLOW = readCiWorkflowShellSource(CI_WORKFLOW_PATH);

function getJobBlock(workflow, jobKey) {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line === `  ${jobKey}:`);
  expect(start, `Missing workflow job: ${jobKey}`).toBeGreaterThanOrEqual(0);

  const block = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (index > start && /^  [a-zA-Z0-9_-]+:/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

describe('merge-group live ref heavy gate (JOV-17037)', () => {
  it('runs a cheap merge_group-only ls-remote gate with no downstream needs on supersede', () => {
    const liveRef = getJobBlock(CI_WORKFLOW, 'ci-merge-group-live-ref');
    expect(liveRef).toContain("if: ${{ github.event_name == 'merge_group' }}");
    expect(liveRef).toContain('timeout-minutes: 2');
    expect(liveRef).toContain('runs-on: ubuntu-24.04');
    expect(liveRef).toContain('merge-group-live-ref-guard.mjs');
    expect(liveRef).toContain(
      "live: ${{ steps.guard.outputs.live || 'false' }}"
    );
    expect(liveRef).toContain('persist-credentials: false');
    expect(liveRef).toContain('sparse-checkout:');
    const { jobs } =
      /** @type {{ jobs: Record<string, { needs?: string | string[] }> }} */ (
        load(readFileSync(CI_WORKFLOW_PATH, 'utf8'))
      );
    expect(jobs['ci-merge-group-supersede']).toBeDefined();
    for (const [id, other] of Object.entries(jobs)) {
      const needs = [other.needs ?? []].flat();
      expect(needs, id).not.toContain('ci-merge-group-supersede');
    }
  });

  it('blocks every named heavy shard job until the queue ref is still live', () => {
    expect(CI_WORKFLOW).toContain('&ci-fast-gate');
    expect(CI_WORKFLOW).toContain(
      "needs.ci-merge-group-live-ref.outputs.live == 'true'"
    );
    for (const jobId of MERGE_GROUP_HEAVY_GATE_JOB_IDS) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job, jobId).toContain('ci-merge-group-live-ref');
      const viaAnchor = job.includes('if: *ci-fast-gate');
      if (viaAnchor) {
        expect(job, jobId).toContain('if: *ci-fast-gate');
      } else {
        expect(job, jobId).toContain(
          "needs.ci-merge-group-live-ref.result == 'success'"
        );
        expect(job, jobId).toContain(
          "needs.ci-merge-group-live-ref.outputs.live == 'true'"
        );
      }
    }
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    expect(units).toContain('ci-heavy-pr-');
    expect(units).toContain('cancel-in-progress:');
  });

  it('keeps admission, live-ref, and PR Ready fan-in wired for merge_group', () => {
    for (const jobId of [
      'ci-fast-typecheck',
      'ci-fast-remaining-shards',
      'ci-unit-tests',
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
      'ci-ios',
      'ci-macos',
      'ci-cross-product-integration',
      'ci-promptfoo-evals',
      'ci-golden-eval-set',
    ]) {
      const job = getJobBlock(CI_WORKFLOW, jobId);
      expect(job, jobId).toContain('ci-merge-group-admission');
      expect(job, jobId).toContain('ci-merge-group-live-ref');
    }
    const ciFast = getJobBlock(CI_WORKFLOW, 'ci-fast');
    expect(ciFast).toContain('ci-merge-group-live-ref');
    expect(ciFast).toContain(
      "needs.ci-merge-group-live-ref.outputs.live == 'true'"
    );
    const mergeReady = getJobBlock(CI_WORKFLOW, 'ci-merge-group-ready');
    expect(mergeReady).toContain('ci-merge-group-live-ref');
  });
});
