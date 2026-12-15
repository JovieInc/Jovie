import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CI_WORKFLOW = readCiWorkflowShellSource(
  resolve(REPO_ROOT, '.github/workflows/ci.yml')
);
const SOURCE_VALIDATION_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/source-validation.yml'),
  'utf8'
);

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

function getStepBlock(job, stepName) {
  const start = job.indexOf(`      - name: ${stepName}\n`);
  expect(start, stepName).toBeGreaterThan(-1);
  const next = job.indexOf('\n      - ', start + 1);
  return job.slice(start, next === -1 ? undefined : next);
}

describe('V8 node compile cache workflow contract (JOV-17126)', () => {
  it('persists NODE_COMPILE_CACHE on merge-queue unit shards', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    const restore = getStepBlock(units, 'Restore V8 node compile cache');
    const save = getStepBlock(units, 'Save V8 node compile cache');
    const runUnits = getStepBlock(units, 'Run unit tests');

    expect(restore).toContain('uses: actions/cache/restore@');
    expect(restore).toContain('${{ runner.temp }}/node-compile-cache');
    expect(restore).toContain("hashFiles('.nvmrc', 'pnpm-lock.yaml')");
    expect(restore).toContain('restore-keys:');
    expect(restore).toContain('id: node-compile-cache');
    expect(runUnits).toContain(
      'NODE_COMPILE_CACHE: ${{ runner.temp }}/node-compile-cache'
    );
    expect(save).toContain('uses: actions/cache/save@');
    expect(save).toContain(
      'steps.node-compile-cache.outputs.cache-primary-key'
    );
    expect(save).toContain("cache-hit != 'true'");
    expect(save).not.toMatch(/^\s+continue-on-error:/m);
    expect(getStepBlock(units, 'Load quarantined unit tests')).toMatch(
      /^\s+if:/m
    );
    expect(units.indexOf('Restore V8 node compile cache')).toBeGreaterThan(
      units.indexOf('Load quarantined unit tests')
    );
    expect(units.indexOf('Run unit tests')).toBeGreaterThan(
      units.indexOf('Restore V8 node compile cache')
    );
  });

  it('mirrors compile-cache restore/save on Source Validation guard-unit lanes', () => {
    expect(SOURCE_VALIDATION_WORKFLOW).toContain(
      'name: Restore V8 node compile cache'
    );
    expect(SOURCE_VALIDATION_WORKFLOW).toContain(
      'name: Save V8 node compile cache'
    );
    expect(SOURCE_VALIDATION_WORKFLOW).toContain(
      'jovie-node-compile-cache-v1-'
    );
  });
});
