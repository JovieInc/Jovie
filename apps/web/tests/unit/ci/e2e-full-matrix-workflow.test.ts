import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('e2e-full-matrix workflow', () => {
  const workflow = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../../../.github/workflows/e2e-full-matrix.yml'
    ),
    'utf8'
  );

  it('seeds release fixtures in provision before uploading the Neon artifact', () => {
    const jobStart = workflow.indexOf('provision-e2e-full-neon:');
    expect(jobStart).toBeGreaterThan(-1);
    const jobEnd = workflow.indexOf('\n  e2e-full-matrix:', jobStart);
    const provisionJob = workflow.slice(jobStart, jobEnd);

    expect(provisionJob).toContain(
      'seed:test-data --ready-creator-releases-only'
    );
    expect(provisionJob).toContain(
      'DATABASE_URL: ${{ steps.neon-branch.outputs.db_url }}'
    );
    expect(provisionJob).toContain("E2E_USE_TEST_AUTH_BYPASS: '1'");
    expect(
      provisionJob.indexOf('Seed authenticated release fixtures')
    ).toBeGreaterThan(provisionJob.indexOf('Run database migrations'));
    expect(
      provisionJob.indexOf('Seed authenticated release fixtures')
    ).toBeLessThan(provisionJob.indexOf('Persist Neon DB connection artifact'));
  });
});
