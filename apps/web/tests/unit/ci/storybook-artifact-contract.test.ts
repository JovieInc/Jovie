import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';
import { readCiWorkflowShellSource } from '../../../../../scripts/lib/__tests__/ci-workflow-shell-source.mjs';

type Step = {
  name?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
};

it('keeps every combined Storybook run on manual Axe with scanned Markdown evidence', () => {
  const root = resolve(import.meta.dirname, '../../../../..');
  const workflow = load(
    readCiWorkflowShellSource(resolve(root, '.github/workflows/ci.yml'))
  ) as { jobs: Record<string, { steps: Step[]; env?: Step['env'] }> };
  const job = workflow.jobs['ci-storybook-surfaces'];
  const surface = job.steps.find(
    step => step.name === 'Run surface elevation matrix (Storybook)'
  );
  const upload = job.steps.find(
    step => step.name === 'Upload combined Storybook failure evidence'
  );
  const scanner = '.github/scripts/guard-playwright-artifacts.mjs';
  const matrixRunner = readFileSync(
    resolve(root, 'scripts/ci/storybook-surface-matrix.mjs'),
    'utf8'
  );
  expect(surface?.env?.JOVIE_STORYBOOK_MANUAL_AXE).toBe('1');
  expect(JSON.stringify(surface)).not.toContain('JOVIE_LIVE_STORYBOOK_CERT');
  expect(surface?.run).toContain(
    'node scripts/ci/storybook-surface-matrix.mjs'
  );
  expect(matrixRunner).toContain(scanner);
  expect(matrixRunner).toContain('--run --');
  expect(matrixRunner).toContain('tests/e2e/storybook-sheet.spec.ts');
  expect(surface?.env?.PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN).toBe('true');
  expect(job.env ?? {}).not.toHaveProperty(
    'PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN'
  );
  expect(upload?.uses).toBe(
    './.github/actions/upload-safe-playwright-artifact'
  );
  expect(upload?.with?.['allow-markdown']).toBe('true');
  const action = readFileSync(
    resolve(root, '.github/actions/upload-safe-playwright-artifact/action.yml'),
    'utf8'
  );
  expect(action).toContain(
    'node "$GITHUB_ACTION_PATH/../../scripts/guard-playwright-artifacts.mjs"'
  );
});
