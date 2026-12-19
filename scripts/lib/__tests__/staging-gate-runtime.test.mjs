import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

it('decides staging admission with only the trusted sparse files and pinned Node', () => {
  const root = resolve(import.meta.dirname, '../../..');
  const workflow = /** @type {any} */ (
    load(
      readFileSync(
        join(root, '.github/workflows/production-release.yml'),
        'utf8'
      )
    )
  );
  const { steps } = workflow.jobs['staging-golden-path-gate'];
  expect(steps.some(step => step.uses?.includes('setup-node-pnpm'))).toBe(
    false
  );
  const setup = steps.find(step =>
    step.uses?.startsWith('actions/setup-node@')
  );
  expect(setup.with['node-version-file']).toBe('.nvmrc');
  const trusted = steps.find(
    step => step.with?.path === 'staging-gate-tooling'
  );
  expect(trusted.with.ref).toBe('${{ job.workflow_sha }}');
  const dir = mkdtempSync(join(tmpdir(), 'staging-gate-'));
  try {
    for (const path of trusted.with['sparse-checkout'].trim().split('\n')) {
      cpSync(join(root, path), join(dir, trusted.with.path, path), {
        recursive: true,
        filter: source => !source.endsWith('/node_modules'),
      });
    }
    const sha = 'a'.repeat(40);
    for (const valid of [true, false]) {
      const result = spawnSync(
        process.execPath,
        ['staging-gate-tooling/scripts/golden-path-staging-gate.mjs'],
        {
          cwd: dir,
          encoding: 'utf8',
          env: {
            EXPECTED_SHA: sha,
            WALK_EXPECTED_SHA: sha,
            WALK_OBSERVED_SHA: sha,
            WALK_STATE: 'passed',
            WALK_COMPLETED_STEPS: '["surface","signup-shell","claim-checkout"]',
            EXPECTED_DEPLOYMENT_ID: 'dpl_test',
            WALK_OBSERVED_DEPLOYMENT_ID: valid ? 'dpl_test' : 'dpl_other',
          },
        }
      );
      expect(result.status, result.stderr).toBe(valid ? 0 : 1);
      const receipt = JSON.parse(
        readFileSync(join(dir, 'golden-path-gate.json'), 'utf8')
      );
      expect(receipt.decision).toBe(valid ? 'pass' : 'blocked');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
