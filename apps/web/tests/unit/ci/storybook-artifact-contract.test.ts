import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

type Step = {
  name: string;
  env?: Record<string, string>;
  run?: string;
  uses?: string;
  with?: Record<string, string>;
};

it('keeps every combined Storybook run on manual Axe with scanned Markdown evidence', () => {
  const source = readFileSync(
    resolve(import.meta.dirname, '../../../../..', '.github/workflows/ci.yml'),
    'utf8'
  );
  const { jobs } = load(source) as {
    jobs: Record<string, { env?: Step['env']; steps: Step[] }>;
  };
  const job = jobs['ci-storybook-surfaces'];
  const surface = job.steps.find(
    step => step.name === 'Run surface elevation matrix (Storybook)'
  );
  expect(surface?.env?.JOVIE_STORYBOOK_MANUAL_AXE).toBe('1');
  expect(JSON.stringify(surface)).not.toContain('JOVIE_LIVE_STORYBOOK_CERT');
  expect(surface?.run).toContain('guard-playwright-artifacts.mjs" --run --');
  expect(surface?.run).toContain('tests/e2e/storybook-sheet.spec.ts');
  expect(surface?.env?.PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN).toBe('true');
  expect(job.env ?? {}).not.toHaveProperty(
    'PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN'
  );
  const upload = job.steps.find(
    step => step.name === 'Upload combined Storybook failure evidence'
  );
  expect(upload?.uses).toBe(
    './.github/actions/upload-safe-playwright-artifact'
  );
  expect(upload?.with?.['allow-markdown']).toBe('true');
});
