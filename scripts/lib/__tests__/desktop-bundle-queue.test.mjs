import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';
import { spawnSync } from '../child-process.mjs';

const rawWorkflow = readFileSync(
  new URL('../../../.github/workflows/ci.yml', import.meta.url),
  'utf8'
);

it('selects the Linux desktop ratchet from the resolved diff and requires its result', () => {
  const workflow = /** @type {{jobs: Record<string, {
    'runs-on': string,
    if: string,
    needs: string[],
    steps: { id?: string, name?: string, run: string, env?: Record<string, string> }[],
  }>}} */ (load(rawWorkflow));
  const jobs = workflow.jobs;
  const paths = jobs['ci-path-changes'];
  const ratchet = jobs['ci-desktop-bundle'];
  const receipt = jobs['ci-product-lane-receipt'];
  expect(ratchet['runs-on']).toBe('ubuntu-24.04');
  expect(ratchet.if).toContain("github.event_name == 'merge_group'");
  expect(ratchet.if).toContain("outputs.run_desktop_bundle == 'true'");
  expect(ratchet.steps.at(-1)?.env?.DESKTOP_BUNDLE_BASE_SHA).toBe(
    '${{ github.event.merge_group.base_sha }}'
  );
  expect(receipt.needs).toContain('ci-desktop-bundle');
  expect(jobs['ci-merge-group-ready'].needs).toContain(
    'ci-product-lane-receipt'
  );

  const root = mkdtempSync(join(tmpdir(), 'desktop-bundle-contract-'));
  try {
    const changedDir = join(root, 'product-lane-classification');
    mkdirSync(changedDir);
    const output = join(root, 'output');
    const selector = paths.steps.find(
      step => step.id === 'desktop-bundle'
    )?.run;
    const evidence = receipt.steps.find(
      step => step.name === 'Require desktop gzip evidence when selected'
    )?.run;
    if (!selector || !evidence)
      throw new Error('Desktop ratchet steps are required');
    /** @param {string} script @param {Record<string, string>} [env] */
    const run = (script, env = {}) =>
      spawnSync('bash', ['-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: root,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: join(root, 'summary'),
          ...env,
        },
      }).status;
    const pathsToCheck = /** @type {const} */ ([
      ['', false],
      ['apps/macos/MenuMonitor/Package.swift', false],
      ['apps/desktop/scripts/bundle-size.json', true],
      ['pnpm-lock.yaml', true],
    ]);
    for (const [changed, selected] of pathsToCheck) {
      writeFileSync(join(changedDir, 'changed-paths.txt'), changed);
      writeFileSync(output, '');
      expect(run(selector)).toBe(0);
      expect(readFileSync(output, 'utf8').trim()).toBe(`selected=${selected}`);
    }
    const evidenceToCheck = /** @type {const} */ ([
      ['true', 'success', 0],
      ['true', 'skipped', 1],
      ['true', 'failure', 1],
      ['true', 'cancelled', 1],
      ['false', 'skipped', 0],
      ['', 'skipped', 1],
    ]);
    for (const [selected, result, status] of evidenceToCheck) {
      expect(run(evidence, { SELECTED: selected, RESULT: result })).toBe(
        status
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
