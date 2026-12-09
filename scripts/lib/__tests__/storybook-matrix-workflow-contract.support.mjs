import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

export const STORYBOOK_SURFACE_MATRIX_SOURCE = readFileSync(
  resolve(REPO_ROOT, 'scripts/ci/storybook-surface-matrix.mjs'),
  'utf8'
);

/** MQ Storybook job delegates Playwright to the shared surface matrix runner. */
export function assertMqStorybookMatrixWiring(jobBlock, spec) {
  const surfaces = jobBlock(
    'ci-storybook-surfaces',
    'ci-cross-product-integration'
  );
  expect(surfaces).toContain('node scripts/ci/storybook-surface-matrix.mjs');
  expect(STORYBOOK_SURFACE_MATRIX_SOURCE).toContain(spec);
  expect(STORYBOOK_SURFACE_MATRIX_SOURCE).toContain(
    'guard-playwright-artifacts.mjs'
  );
  expect(STORYBOOK_SURFACE_MATRIX_SOURCE).toContain(
    '--config=playwright.config.storybook.ts'
  );
}
