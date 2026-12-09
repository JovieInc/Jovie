import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';

type Step = {
  name?: string;
  run?: string;
  uses?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
  'continue-on-error'?: boolean;
};
type Workflow = { jobs: Record<string, { steps: Step[] }> };

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const workflow = (name: string) =>
  parseYaml(
    readFileSync(resolve(REPO_ROOT, '.github/workflows', name), 'utf8')
  ) as Workflow;

const BUDGET_STEP = 'Enforce authed route initial JS budgets';
const RENDER_STEP = 'Enforce route render modes and HTML weight';
const SERVERLESS_STEP = 'Enforce serverless function uncompressed size';
const BUDGET_RUN =
  'node apps/web/scripts/route-js-budget.mjs --next-dir apps/web/.next';
const RENDER_RUN =
  'node apps/web/scripts/route-render-modes.mjs --next-dir apps/web/.next';
const SERVERLESS_RUN =
  'node apps/web/scripts/serverless-function-size-guard.mjs --next-dir apps/web/.next';

/** The two jobs that build the web app with the secret-free mock env. */
const JOBS = [
  {
    label: 'source-validation.yml#coverage (PR head)',
    steps: workflow('source-validation.yml').jobs.coverage.steps,
    build: 'Build exact PR head',
  },
  {
    label: 'ci.yml#ci-build-layout (combined head)',
    steps: workflow('ci.yml').jobs['ci-build-layout'].steps,
    build: 'Build exact combined head',
  },
];

describe('build-output performance ratchets are wired as blocking steps', () => {
  it.each(JOBS)(
    '$label runs build-output ratchets after its build',
    ({ steps, build }) => {
      const names = steps.map(step => step.name);
      const budget = steps.find(step => step.name === BUDGET_STEP);
      const render = steps.find(step => step.name === RENDER_STEP);
      const serverless = steps.find(step => step.name === SERVERLESS_STEP);
      expect(budget?.run).toBe(BUDGET_RUN);
      const retention = steps.find(
        step => step.name === 'Retain route JS attribution'
      );
      if (build === 'Build exact combined head') {
        const stage = steps.find(
          step => step.name === 'Stage route JS attribution'
        );
        expect(stage?.if).toBe(
          "failure() && steps.route-js-budget.outcome == 'failure' && hashFiles('route-js-attribution.json') != ''"
        );
        expect(stage?.run).toBe(
          'node .github/scripts/guard-playwright-artifacts.mjs --run -- true'
        );
        expect(stage?.env?.PLAYWRIGHT_ARTIFACT_PATHS).toBe(
          budget?.env?.ROUTE_JS_DIAGNOSTIC_ARTIFACT
        );
        expect(names.indexOf('Stage route JS attribution')).toBeGreaterThan(
          names.indexOf(BUDGET_STEP)
        );
        expect(names.indexOf('Retain route JS attribution')).toBeGreaterThan(
          names.indexOf('Stage route JS attribution')
        );
        expect(retention?.if).toBe(
          "failure() && steps.stage-route-js-attribution.outcome == 'success' && hashFiles('route-js-attribution.json') != ''"
        );
        expect(retention?.uses).toBe(
          './.github/actions/upload-safe-playwright-artifact'
        );
        expect(retention?.with?.['if-no-files-found']).toBe('error');
      } else {
        expect(retention?.if).toBe(
          "failure() && steps.route-js-budget.outcome == 'failure'"
        );
      }
      expect(retention?.with?.path).toBe(
        budget?.env?.ROUTE_JS_DIAGNOSTIC_ARTIFACT
      );
      expect(retention?.with?.path).toMatch(/route-js-attribution\.json$/);
      expect(names.indexOf('Retain route JS attribution')).toBeGreaterThan(
        names.indexOf(BUDGET_STEP)
      );
      expect(render?.run).toBe(RENDER_RUN);
      expect(serverless?.run).toBe(SERVERLESS_RUN);
      expect(names.indexOf(BUDGET_STEP)).toBeGreaterThan(names.indexOf(build));
      expect(names.indexOf(RENDER_STEP)).toBeGreaterThan(
        names.indexOf(BUDGET_STEP)
      );
      expect(names.indexOf(SERVERLESS_STEP)).toBeGreaterThan(
        names.indexOf(RENDER_STEP)
      );
      // Same condition as the budget step, so a build that ran is always read.
      expect(render?.if).toBe(budget?.if);
      expect(serverless?.if).toBe(budget?.if);
      for (const step of [budget, render, serverless]) {
        expect(step?.['continue-on-error']).toBeUndefined();
        expect(step?.run).not.toMatch(/\|\|\s*true|--write|--init/);
        // Build output only: no secrets, no deployment, no network.
        expect(JSON.stringify(step?.env ?? {})).not.toMatch(/secrets\./);
      }
    }
  );

  it('measures the same hermetic build in both jobs', () => {
    const [pr, queue] = JOBS.map(({ steps, build }) => {
      const env = steps.find(step => step.name === build)?.env ?? {};
      return Object.fromEntries(
        Object.entries(env).filter(([key]) => /^NEXT_/.test(key))
      );
    });
    expect(pr).toEqual(queue);
    expect(pr).toMatchObject({
      NEXT_PUBLIC_AUTH_MOCK: '1',
      NEXT_PUBLIC_E2E_MODE: '1',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3230',
    });
    expect(JSON.stringify(pr)).not.toMatch(/secrets\.|vars\./);
  });

  it('ships the scripts and committed baselines the steps read', () => {
    for (const file of [
      'apps/web/scripts/route-js-budget.mjs',
      'apps/web/scripts/route-js-budgets.json',
      'apps/web/scripts/route-render-modes.mjs',
      'apps/web/scripts/route-render-modes.json',
      'apps/web/scripts/serverless-function-size-guard.mjs',
      'apps/web/scripts/serverless-function-size-baseline.json',
    ])
      expect(existsSync(resolve(REPO_ROOT, file)), file).toBe(true);
  });
});

describe('Smooth surface regression ratchet', () => {
  it('ships hermetic --check + planted tests and public baselines', () => {
    // Assert scripts + JSON baselines only — do not string-assert
    // docs/performance/smooth/README.md here (JOV-12618 structural-asserted
    // docs must match structural-control-paths; README is not on that ere).
    for (const file of [
      'apps/web/scripts/performance-smooth-ratchet.ts',
      'apps/web/scripts/performance-smooth-ratchet.test.ts',
      'docs/performance/smooth/baselines/homepage.desktop.json',
      'docs/performance/smooth/baselines/artist-profile.desktop.json',
      'docs/performance/smooth/baselines/summary.json',
    ])
      expect(existsSync(resolve(REPO_ROOT, file)), file).toBe(true);
  });

  it('keeps Smooth on the budgets-guard path (no second controller, LH non-blocking)', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(REPO_ROOT, 'apps/web/package.json'), 'utf8')
    ) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['perf:smooth:ratchet:check']).toContain(
      'performance-smooth-ratchet.ts --check'
    );
    expect(pkg.scripts?.['test:budgets']).toContain(
      'performance-budgets-guard.ts'
    );
    // Lighthouse entry gate must stay advisory — Smooth is the blocking CWV gate.
    const coverageSteps = workflow('source-validation.yml').jobs.coverage.steps;
    expect(
      coverageSteps.some(step => /lighthouse/i.test(String(step.name ?? '')))
    ).toBe(false);
  });
});
