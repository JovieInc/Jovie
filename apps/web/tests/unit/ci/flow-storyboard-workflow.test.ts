import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

type Step = {
  if: string;
  run: string;
  env?: Record<string, string>;
};
const workflow = load(
  readFileSync(
    resolve(
      import.meta.dirname,
      '../../../../../.github/workflows/staging-checkout-certification.yml'
    ),
    'utf8'
  )
) as { jobs: Record<string, { steps: Step[] }> };
const paid = workflow.jobs['preview-certification'].steps;
const controls = workflow.jobs['preview-certification-controls'].steps;
const publisher = paid.at(-1)!;

it('keeps execution and secret resolution exclusive to the trusted paid job', () => {
  expect(controls.at(-1)).toEqual(publisher);
  expect(paid.filter(step => step.env?.LINEAR_API_KEY)).toEqual([publisher]);
  expect(publisher.if).toBe(
    "${{ !cancelled() && github.job == 'preview-certification' && github.ref == 'refs/heads/main' && steps.producer-integrity.outputs.status == 'success' && env.GOLDEN_PATH_CHECKOUT_TRACK == 'paid' }}"
  );
  expect(publisher.env?.LINEAR_API_KEY).toBe(
    "${{ github.job == 'preview-certification' && secrets.LINEAR_API_KEY || '' }}"
  );
  const walk = paid.find(step => step.run?.includes('golden-path.spec.ts'));
  expect(walk).toBeDefined();
  expect(walk).not.toHaveProperty('continue-on-error');
});

it.each([
  [0, 'published'],
  [1, '::warning::Private storyboard not confirmed (publisher exit 1)'],
  [124, '::warning::Private storyboard not confirmed (publisher exit 124)'],
  [137, '::warning::Private storyboard not confirmed (publisher exit 137)'],
] as const)('keeps publisher exit %i advisory', (status, message) => {
  const result = spawnSync(
    'bash',
    [
      '-c',
      `
    git() { if [[ $1 == rev-parse ]]; then echo fixture; fi; }
    timeout() {
      [[ "$*" == "--kill-after=5s 90s node apps/web/scripts/publish-flow-storyboard.mjs" ]] || return 2
      return ${status}
    }
    ${publisher.run}
  `,
    ],
    {
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        GITHUB_SHA: 'fixture',
        LINEAR_API_KEY: 'fixture',
      },
    }
  );
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(message);
  expect(result.stdout).not.toContain('fixture');
});
