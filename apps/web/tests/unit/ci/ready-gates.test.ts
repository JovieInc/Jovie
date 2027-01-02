import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { load as parseYaml } from 'js-yaml';
import { afterAll, describe, expect, it } from 'vitest';

// JOV-7707: the PR Ready and Merge Group Ready aggregators are proven by
// executing their shipped shell against needs.* results, so every gate they
// read must block, and no needed job can be dropped from the decision.

type Job = {
  if?: string;
  needs?: string[];
  steps: {
    id?: string;
    name?: string;
    if?: string;
    run?: string;
    env?: Record<string, string>;
  }[];
};
const repoRoot = resolve(import.meta.dirname, '../../../../..');
const ci = parseYaml(
  readFileSync(resolve(repoRoot, '.github/workflows/ci.yml'), 'utf8')
) as { jobs: Record<string, Job> };
const summaryDir = mkdtempSync(join(tmpdir(), 'jovie-ready-gates-'));

afterAll(() => rmSync(summaryDir, { recursive: true, force: true }));

type Scenario = {
  results?: Record<string, string>;
  outputs?: Record<string, string>;
  /** Forced step outcomes, by step id or name. */
  steps?: Record<string, string>;
};

// Defaults describe a fully selected, admitted, all-green head.
const defaultOutputs: Record<string, string> = {
  'ci-merge-group-admission.admitted': 'true',
  'ci-merge-group-admission.obsolete': 'false',
  'ci-path-changes.is_noop_merge_group': 'false',
  'ci-path-changes.blog_content_only': 'false',
  'ci-path-changes.selected_lanes': 'ios,mac,web,operations,cross-product',
};
const defaultResults: Record<string, string> = {
  // Content-only qualification runs only for blog-only heads.
  'ci-blog-content': 'skipped',
};

type StepState = { outcome: string; outputs: Record<string, string> };

/** Evaluate an Actions expression. These use only operators JS shares. */
function evaluate(
  expression: string,
  scenario: Scenario,
  steps: Record<string, StepState>,
  status: string
) {
  const needs = new Proxy(
    {},
    {
      get: (_target, need) => {
        const job = String(need);
        return {
          result: scenario.results?.[job] ?? defaultResults[job] ?? 'success',
          outputs: new Proxy(
            {},
            {
              get: (_outputs, name) => {
                const key = `${job}.${String(name)}`;
                return (
                  scenario.outputs?.[key] ??
                  defaultOutputs[key] ??
                  (String(name).startsWith('run_') ? 'true' : '')
                );
              },
            }
          ),
        };
      },
    }
  );
  const source = expression.replace(
    /\b(needs|steps)\.([\w-]+)/g,
    (_match, context: string, id: string) => `${context}[${JSON.stringify(id)}]`
  );
  return runInNewContext(source, {
    needs,
    steps: new Proxy(steps, {
      get: (known, id) =>
        known[String(id)] ?? { outcome: 'skipped', outputs: {} },
    }),
    job: { status },
    runner: { environment: 'github-hosted' },
    vars: {},
    github: { event: { merge_group: {} } },
    always: () => true,
    cancelled: () => false,
    success: () => status === 'success',
    failure: () => status === 'failure',
  });
}

function outputMap(text: string) {
  return Object.fromEntries(
    text
      .split('\n')
      .map(line => line.split('='))
      .filter(parts => parts[0])
      .map(([key, ...rest]) => [key, rest.join('=')])
  );
}

// These steps need the runner, the network or the checkout. The simulation
// gives them an outcome instead of running them.
const RUNNER_ONLY =
  /GITHUB_WORKSPACE|pip install|scripts\/lib\/merge-group-lockfile-proof/;

function runReady(jobId: string, scenario: Scenario = {}) {
  const job = ci.jobs[jobId];
  const outputDir = mkdtempSync(join(summaryDir, 'out-'));
  const outputFile = join(outputDir, 'github_output');
  const steps: Record<string, StepState> = {};
  let status = 'success';
  let output = '';
  for (const step of job?.steps ?? []) {
    const value = (expression: string) =>
      evaluate(expression, scenario, steps, status);
    const fillIn = (text: string) =>
      text.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_match, expression: string) =>
        String(value(expression) ?? '')
      );
    const condition = (step.if ?? 'success()')
      .trim()
      .replace(/^\$\{\{|\}\}$/g, '');
    const selected =
      (/\b(?:always|cancelled|success|failure)\(\)/.test(condition) ||
        status === 'success') &&
      Boolean(value(condition));
    let outcome = selected ? 'success' : 'skipped';
    writeFileSync(outputFile, '');
    if (selected && scenario.steps?.[step.id ?? step.name ?? ''])
      outcome = scenario.steps[step.id ?? step.name ?? ''] ?? outcome;
    else if (selected && step.run && !RUNNER_ONLY.test(step.run)) {
      const env = Object.fromEntries(
        Object.entries(step.env ?? {}).map(([key, text]) => [key, fillIn(text)])
      );
      const result = spawnSync('bash', ['-c', fillIn(step.run)], {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH ?? '',
          GITHUB_EVENT_NAME:
            jobId === 'ci-merge-group-ready' ? 'merge_group' : 'pull_request',
          GITHUB_STEP_SUMMARY: join(summaryDir, `${jobId}.md`),
          GITHUB_OUTPUT: outputFile,
          NODE_ENV: 'test',
          ...env,
        },
      });
      output += result.stdout + result.stderr;
      if (result.status !== 0) outcome = 'failure';
    }
    if (step.id)
      steps[step.id] = {
        outcome,
        outputs: outputMap(readFileSync(outputFile, 'utf8')),
      };
    if (outcome === 'failure') status = 'failure';
  }
  return {
    status: status === 'success' ? 0 : 1,
    stdout: output,
    stderr: '',
    steps,
  };
}

const referencedResults = (jobId: string) => [
  ...new Set(
    [
      ...(ci.jobs[jobId]?.steps ?? [])
        .map(step => JSON.stringify([step.if, step.env, step.run]))
        .join('\n')
        .matchAll(/needs\.([\w-]+)\.(?:result|outputs)/g),
    ].map(match => match[1] ?? '')
  ),
];

describe.each([
  ['ci-pr-ready', "github.event_name == 'pull_request'"],
  ['ci-merge-group-ready', "github.event_name == 'merge_group'"],
])('%s aggregator', (jobId, event) => {
  const job = ci.jobs[jobId] as Job;

  it('always runs for its event and reads exactly the jobs it needs', () => {
    expect(job.if).toContain('always()');
    expect(job.if).toContain(event);
    expect(referencedResults(jobId).sort()).toEqual(
      [...(job.needs ?? [])].sort()
    );
  });

  it('passes a fully selected all-green head', () => {
    const result = runReady(jobId);
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });

  it('blocks when any needed job fails or is cancelled', () => {
    for (const need of job.needs ?? [])
      for (const outcome of ['failure', 'cancelled']) {
        const result = runReady(jobId, { results: { [need]: outcome } });
        expect(result.status, `${need}=${outcome}`).not.toBe(0);
      }
  }, 30_000);
});

describe('ci-pr-ready source lane', () => {
  it('keeps merge-group integration evidence off the source PR gate', () => {
    expect(ci.jobs['ci-pr-ready']?.needs).not.toEqual(
      expect.arrayContaining(['ci-build-layout'])
    );
    for (const heavy of [
      'ci-a11y',
      'ci-layout-guard',
      'ci-build-layout',
      'ci-build-ovie',
      'ci-typecheck-ovie',
      'ci-storybook-surfaces',
    ])
      expect(ci.jobs['ci-pr-ready']?.needs, heavy).not.toContain(heavy);
  });

  it('treats a skipped visual compare as red on homepage and marketing PRs (JOV-5960)', () => {
    // Move 2 split: each flag selects the shared build plus its own suites.
    const flagSuites = {
      run_homepage_visual: ['ci-visual-snapshot-homepage'],
      run_marketing_dom: [
        'ci-visual-marketing-dom',
        'ci-visual-marketing-routes',
      ],
    } as const;
    for (const [flag, suites] of Object.entries(flagSuites)) {
      const outputs = {
        'ci-path-changes.run_homepage_visual': 'false',
        'ci-path-changes.run_marketing_dom': 'false',
        [`ci-path-changes.${flag}`]: 'true',
      };
      const skippedBuild = runReady('ci-pr-ready', {
        outputs,
        results: { 'ci-visual-snapshot-compare': 'skipped' },
      });
      expect(skippedBuild.status, flag).toBe(1);
      expect(skippedBuild.stdout).toContain('skipped is not green');
      // A skipped selected suite is red even when the shared build passed.
      for (const suite of suites) {
        const skippedSuite = runReady('ci-pr-ready', {
          outputs,
          results: { [suite]: 'skipped' },
        });
        expect(skippedSuite.status, `${flag}:${suite}`).toBe(1);
        expect(skippedSuite.stdout).toContain('skipped is not green');
      }
    }
    const unrelated = runReady('ci-pr-ready', {
      outputs: {
        'ci-path-changes.run_homepage_visual': 'false',
        'ci-path-changes.run_marketing_dom': 'false',
      },
      results: {
        'ci-visual-snapshot-compare': 'skipped',
        'ci-visual-snapshot-homepage': 'skipped',
        'ci-visual-marketing-dom': 'skipped',
        'ci-visual-marketing-routes': 'skipped',
      },
    });
    expect(unrelated.status, unrelated.stdout).toBe(0);
  });
});

describe('ci-merge-group-ready combined head', () => {
  // JOV-18258: these inputs used to fail a separate chained summary job.
  it('stays red when a folded summary input or step does not succeed', () => {
    for (const need of [
      'ci-fast-typecheck',
      'ci-fast-remaining-shards',
      'ci-profile-admission-browser',
      'ci-profile-viewport-sweep',
      'ci-fast-structural-python',
      'ci-fast-structural-web',
      'ci-fast-structural-lanes-shards',
      'ci-lockfile-preflight',
    ])
      for (const outcome of ['failure', 'cancelled', 'skipped', '']) {
        const result = runReady('ci-merge-group-ready', {
          results: { [need]: outcome },
        });
        expect(result.status, `${need}=${outcome}`).toBe(1);
        expect(result.steps.evaluate?.outcome, need).toBe('failure');
      }
    for (const step of [
      'checkout',
      'Download lanes coverage a',
      'coverage',
      'lane-intake',
      'lane-join',
      'lane-final',
    ]) {
      const result = runReady('ci-merge-group-ready', {
        steps: { [step]: 'failure' },
      });
      expect(result.steps.evaluate?.outcome, step).toBe('failure');
    }
  }, 30_000);

  it('still joins and uploads the lane receipt when ci-fast is red', () => {
    const { steps } = runReady('ci-merge-group-ready', {
      results: { 'ci-fast-typecheck': 'failure' },
    });
    expect(steps['ci-fast']?.outcome).toBe('failure');
    expect(steps['lane-join']?.outcome).toBe('success');
    expect(steps['lane-final']?.outcome).toBe('success');
  });

  it('passes an obsolete group without running the folded summaries', () => {
    const result = runReady('ci-merge-group-ready', {
      outputs: {
        'ci-merge-group-admission.admitted': 'false',
        'ci-merge-group-admission.obsolete': 'true',
      },
      results: { 'ci-fast-structural-lanes-shards': 'skipped' },
    });
    expect(result.status, result.stdout).toBe(0);
    expect(result.steps['ci-fast']?.outcome).toBe('skipped');
    expect(result.steps['lane-final']?.outcome).toBe('skipped');
  });

  const laneGates: [string, string][] = [
    ['ci-unit-tests', 'run_web'],
    ['ci-build-layout', 'run_web'],
    ['ci-build-ovie', 'run_web'],
    ['ci-typecheck-ovie', 'run_web'],
    // Wave 1: Storybook + MG Lighthouse stay off MG PR Ready fail-close.
    ['ci-ios', 'run_ios'],
    ['ci-macos', 'run_macos'],
    ['ci-cross-product-integration', 'run_cross_product'],
    ['neon-db', 'run_neon'],
    ['ci-promptfoo-evals', 'run_promptfoo_evals'],
    ['ci-golden-eval-set', 'run_golden_eval_set'],
    ['ci-visual-snapshot-homepage', 'run_homepage_visual'],
    ['ci-visual-marketing-dom', 'run_marketing_dom'],
    ['ci-visual-marketing-routes', 'run_marketing_dom'],
  ];

  it('accepts skipped lanes only when their paths were not selected', () => {
    for (const [need, flag] of laneGates) {
      const outputs = { [`ci-path-changes.${flag}`]: 'false' };
      const unselected = runReady('ci-merge-group-ready', {
        outputs,
        results: Object.fromEntries(
          laneGates
            .filter(([, other]) => other === flag)
            .map(([other]) => [other, 'skipped'])
        ),
      });
      expect(unselected.status, `${need} unselected`).toBe(0);
      const ranAnyway = runReady('ci-merge-group-ready', {
        outputs,
        results: { [need]: 'success' },
      });
      expect(ranAnyway.status, `${need} ran unselected`).not.toBe(0);
      const skippedWhenSelected = runReady('ci-merge-group-ready', {
        results: { [need]: 'skipped' },
      });
      expect(skippedWhenSelected.status, `${need} skipped`).not.toBe(0);
    }
  });

  it('neutralizes only an explicitly obsolete group', () => {
    const obsolete = runReady('ci-merge-group-ready', {
      outputs: {
        'ci-merge-group-admission.admitted': 'false',
        'ci-merge-group-admission.obsolete': 'true',
      },
      results: { 'ci-fast': 'cancelled' },
    });
    expect(obsolete.status, obsolete.stdout).toBe(0);
    expect(obsolete.stdout).not.toContain('Claimed merge suite scope');
    const undecided = runReady('ci-merge-group-ready', {
      outputs: {
        'ci-merge-group-admission.admitted': 'false',
        'ci-merge-group-admission.obsolete': 'false',
      },
    });
    expect(undecided.status).toBe(1);
    expect(undecided.stdout).not.toContain('Claimed merge suite scope');
  });

  it('claims full_web_units only after the required checks pass', () => {
    const green = runReady('ci-merge-group-ready');
    expect(green.status, green.stdout + green.stderr).toBe(0);
    expect(green.stdout).toContain('Claimed merge suite scope: full_web_units');
    const failedUnits = runReady('ci-merge-group-ready', {
      results: { 'ci-unit-tests': 'failure' },
    });
    expect(failedUnits.status).not.toBe(0);
    expect(failedUnits.stdout).not.toContain('Claimed merge suite scope');
  });
});
