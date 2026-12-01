import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getJobBlock } from './deploy-workflow-yaml';

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  '..'
);
const controller = readFileSync(
  resolve(repoRoot, '.github/workflows/production-controller.yml'),
  'utf8'
);

describe('production controller full-history checkouts', () => {
  it('uses blobless clones for authorization and changelog jobs', () => {
    for (const jobName of [
      'authorize-production',
      'publish-customer-changelog',
      'changelog-staleness',
    ] as const) {
      const job = getJobBlock(controller, jobName);
      expect(job, jobName).toContain('fetch-depth: 0');
      expect(job, jobName).toContain('filter: blob:none');
    }
  });
});
