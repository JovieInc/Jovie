import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testDir, '..', '..', '..', '..', '..');
const workflowPath = resolve(
  repoRoot,
  '.github/workflows/test-coverage-audit.yml'
);

function getStepBlock(workflow: string, stepName: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line.trim() === `- name: ${stepName}`);

  expect(start, `Missing workflow step: ${stepName}`).toBeGreaterThanOrEqual(0);

  const block: string[] = [];
  for (let index = start; index < lines.length; index++) {
    const line = lines[index]!;
    if (index > start && line.startsWith('      - name: ')) break;
    block.push(line);
  }

  return block.join('\n');
}

function runCoverageMerge(blobs: Record<string, string>) {
  const tmp = mkdtempSync(resolve(tmpdir(), 'jovie-coverage-merge-'));
  try {
    const blobDirectory = resolve(tmp, 'nightly-coverage');
    const binDirectory = resolve(tmp, 'bin');
    mkdirSync(blobDirectory);
    mkdirSync(binDirectory);
    for (const [name, content] of Object.entries(blobs)) {
      writeFileSync(resolve(blobDirectory, name), content);
    }
    writeFileSync(
      resolve(binDirectory, 'pnpm'),
      '#!/bin/sh\nprintf "%s\\n" "$@"\n',
      { mode: 0o755 }
    );
    const step = getStepBlock(
      readFileSync(workflowPath, 'utf8'),
      'Run coverage'
    );
    return spawnSync(
      '/bin/bash',
      ['-e', '-c', step.split('        run: |\n')[1]!],
      {
        encoding: 'utf8',
        env: { ...process.env, PATH: binDirectory, RUNNER_TEMP: tmp },
      }
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

describe('test coverage audit workflow', () => {
  it('runs daily and manually without publishing report PRs', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const triggers = workflow.split('\non:\n')[1]!.split('\npermissions:')[0]!;

    expect(triggers).toContain(
      '  repository_dispatch:\n    types: [clock_test_coverage_audit]'
    );
    expect(triggers).toContain('  workflow_dispatch:');
    expect(triggers).not.toMatch(/^  (push|schedule):/m);
    expect(workflow).not.toContain('Open coverage report PR');
  });

  it('preserves the coverage budget across parallel collection and publication', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const [shard, audit] = [
      ...workflow.matchAll(/^\s+timeout-minutes:\s+(\d+)$/gm),
    ].map(match => Number(match[1]));
    expect(shard! + audit!).toBe(90);
    expect(workflow).toContain('shard: [1, 2, 3, 4]');
  });

  it('preserves the single non-cancelling coverage producer', () => {
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).toMatch(
      /concurrency:\n(?:\s+#.*\n)*\s+group: test-coverage-audit\n\s+cancel-in-progress: false/
    );
  });

  it('restores the successful main-run artifact using only read permissions', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const restoreStep = getStepBlock(
      workflow,
      'Restore artifact coverage baseline'
    );

    expect(restoreStep).toContain(
      "restoreCoverageBaseline({ onMissing: 'bootstrap-expired' })"
    );
    expect(restoreStep).toContain('GH_TOKEN: ${{ github.token }}');
    expect(
      workflow.indexOf('- name: Restore artifact coverage baseline')
    ).toBeLessThan(workflow.indexOf('- name: Run coverage'));
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('actions: read');
    expect(workflow).not.toContain('create-github-app-token');
    expect(workflow).not.toContain('git push');
    expect(workflow).not.toContain('permission-pull-requests: write');
    const artifacts = getStepBlock(workflow, 'Upload artifacts');
    expect(artifacts).not.toContain('if: always()');
    expect(artifacts).toContain('if-no-files-found: error');
    expect(artifacts).toContain('name: coverage-audit-${{ github.run_id }}');
    expect(artifacts).toContain('retention-days: 14');
    expect(artifacts).toContain('apps/web/reports/test-coverage-snapshot.json');
    expect(artifacts).toContain('docs/TEST_COVERAGE_HEATMAP.md');
  });

  it('collects the same coverage selector and binds blobs to the same head and attempt', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const collect = getStepBlock(workflow, 'Collect shard coverage');
    const download = getStepBlock(workflow, 'Download exact coverage blobs');

    expect(collect).toContain('pnpm --filter @jovie/web test:coverage');
    expect(collect).toContain('--shard="$SHARD/4" --reporter=blob');
    expect(collect).toContain('--reporter=github-actions');
    expect(getStepBlock(workflow, 'Upload coverage blob')).toContain(
      'coverage-audit-blob-${{ github.sha }}-a${{ github.run_attempt }}-${{ matrix.shard }}'
    );
    expect(download).toContain(
      'coverage-audit-blob-${{ github.sha }}-a${{ github.run_attempt }}-*'
    );
    expect(workflow.match(/ref: \$\{\{ github.sha \}\}/g)).toHaveLength(2);
    expect(
      getStepBlock(workflow, 'Require successful coverage shards')
    ).toContain('SHARD_RESULT: ${{ needs.coverage-shards.result }}');
    expect(workflow).toContain('needs: [coverage-shards, audit]');
  });

  it('merges only the complete exact set of nonempty shard blobs', () => {
    const complete = Object.fromEntries(
      [1, 2, 3, 4].map(shard => [`shard-${shard}.json`, '{}'])
    );
    const merged = runCoverageMerge(complete);
    expect(merged.status).toBe(0);
    expect(merged.stdout).toMatch(/--merge-reports=.*\/nightly-coverage/);

    const { 'shard-4.json': fourth, ...missing } = complete;
    const partialSets = [
      missing,
      { ...missing, 'unexpected.json': fourth! },
      {
        ...complete,
        'shard-4.json': '',
      },
    ];
    for (const partial of partialSets) {
      const rejected = runCoverageMerge(partial);
      expect(rejected.status).toBe(1);
      expect(rejected.stdout).toContain('::error::');
      expect(rejected.stdout).not.toContain('--merge-reports=');
    }
  });

  it('gates RED-surface decay against the restored artifact snapshot before rewriting it', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const checkStep = getStepBlock(
      workflow,
      'Check RED-surface coverage drift'
    );
    const generateIndex = workflow.indexOf('- name: Generate heatmap');
    const checkIndex = workflow.indexOf(
      '- name: Check RED-surface coverage drift'
    );

    expect(checkStep).toContain('pnpm run test:coverage:diff');
    expect(checkIndex).toBeGreaterThan(-1);
    expect(generateIndex).toBeGreaterThan(checkIndex);
    expect(
      workflow.indexOf('- name: Verify complete audit reports')
    ).toBeGreaterThan(generateIndex);
    expect(workflow.indexOf('- name: Upload artifacts')).toBeGreaterThan(
      workflow.indexOf('- name: Verify complete audit reports')
    );
  });

  it('refreshes quality-gap evidence when a successful main audit finishes', () => {
    const workflow = readFileSync(
      resolve(repoRoot, '.github/workflows/quality-gap-finder.yml'),
      'utf8'
    );
    expect(workflow).toContain('workflows: [Test Coverage Audit]');
    expect(workflow).toContain('types: [completed]');
    expect(workflow).toContain(
      "github.event.workflow_run.conclusion == 'success'"
    );
    expect(workflow).toContain(
      "github.event.workflow_run.head_branch == 'main'"
    );
    expect(workflow).toContain('actions: read');
    expect(getStepBlock(workflow, 'Restore coverage evidence')).toContain(
      "restoreCoverageBaseline({ onQuota: 'defer', onMissing: 'bootstrap' })"
    );
    expect(workflow.indexOf('- name: Restore coverage evidence')).toBeLessThan(
      workflow.indexOf('- name: Find and file quality gaps')
    );
  });

  it('keeps standard unit shards coverage-off while the exact-head lane collects', () => {
    const ciWorkflow = readFileSync(
      resolve(repoRoot, '.github/workflows/ci.yml'),
      'utf8'
    );
    // Exact-head V8 collection runs in the ci-exact-head-coverage-shard
    // matrix, which ci-exact-head-coverage merges and ratchets.
    const unitJob = ciWorkflow.slice(
      ciWorkflow.indexOf('  ci-unit-tests:'),
      ciWorkflow.indexOf('  ci-exact-head-coverage-shard:')
    );
    const coverageJob = ciWorkflow.slice(
      ciWorkflow.indexOf('  ci-exact-head-coverage-shard:'),
      ciWorkflow.indexOf('  ci-exact-head-coverage:')
    );

    expect(unitJob).not.toContain('test:coverage');
    expect(coverageJob).toContain('pnpm --filter @jovie/web test:coverage');
    expect(coverageJob).not.toContain('test:coverage:diff');
  });

  it('alerts Slack on failure and does not file GitHub issues', () => {
    const workflow = readFileSync(workflowPath, 'utf8');
    const notifyStep = getStepBlock(workflow, 'Slack alert on failure');

    expect(notifyStep).toContain('SLACK_WEBHOOK_URL');
    expect(notifyStep).toContain('failure()');
    expect(notifyStep).toContain('curl -sS -X POST');
    expect(workflow).not.toContain('issues: write');
    expect(workflow).not.toContain('gh issue create');
    expect(workflow).not.toContain('__retired_linear_only__');
  });
});
