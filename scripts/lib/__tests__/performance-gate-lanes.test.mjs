import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { collectAliasGraduation } from '../public-profile-alias-graduation.mjs';

// The exact staged-build performance gate is two steps on one runner:
// authenticated routes then entry-route Lighthouse, and the public-profile
// alias budgets. JOV-17681: they ran side by side from #23614 on, and two timed
// browsers on one runner slow each other down, so each now has the runner to
// itself. Either failure blocks promotion with the exact-build subtype.
// JOV-16090: the public suite runs only after the dashboard suite passed. A
// build that already failed cannot be promoted, so its 6 x (3 warm-up + 20
// measured) alias loads would only add traffic to the deployment URL.
const root = resolve(import.meta.dirname, '../../..');
/** @type {{ jobs: Record<string, { outputs: Record<string, string>, steps: Array<Record<string, any>> }> }} */
const workflow = /** @type {any} */ (
  load(
    readFileSync(join(root, '.github/workflows/production-release.yml'), 'utf8')
  )
);
const steps = workflow.jobs['promote-production'].steps;
const indexOfStep = id => steps.findIndex(item => item.id === id);
const dashboardGate = steps[indexOfStep('performance-gate')];
const publicGate = steps[indexOfStep('public-profile-performance-gate')];
const gates = [dashboardGate, publicGate];

describe('exact-build performance gate suites', () => {
  const backgrounded = script => {
    const sourced = [
      ...script.matchAll(/source "\$GITHUB_WORKSPACE\/([^"]+)"/g),
    ].map(([, path]) => readFileSync(join(root, path), 'utf8'));
    return [script, ...sourced].flatMap(
      text => text.match(/^.*(?<![&>|<])&(?![&>]).*$/gm) ?? []
    );
  };

  it('keeps every budget family, run count and fail-closed handler', () => {
    for (const [gate, needles] of /** @type {const} */ ([
      [
        dashboardGate,
        [
          'scripts/performance-budgets-guard.ts',
          'scripts/lighthouse-entry-gate.ts',
          '--runs 3',
          '--route-id creator-tasks',
          '--lcp-report-only',
          'fail_performance_gate "Canonical six-route browser budgets failed',
          'fail_performance_gate "Throttled-mobile entry-route CLS or measurement failed',
        ],
      ],
      [
        publicGate,
        [
          'scripts/performance-budgets-guard.ts',
          '--runs 5',
          'public-profile-releases',
          'fail_performance_gate "Exact staged-build public-profile alias budgets failed on blocking pages (${blocking})."',
        ],
      ],
    ])) {
      for (const needle of needles) expect(gate.run).toContain(needle);
      expect(gate.run).not.toContain('|| true');
      expect(gate['continue-on-error']).toBeUndefined();
      expect(gate['timeout-minutes']).toBe(20);
    }
    // Two warnings, both from the certified-only alias rule (Tim 2026-10-31):
    // uncertified routes that miss, and an unreadable ledger (which also
    // files a P1 so it is never silent).
    expect(dashboardGate.run).not.toContain('::warning::');
    expect(publicGate.run.match(/::warning::/g) ?? []).toHaveLength(2);
    expect(publicGate.run).toMatch(
      /if \[ "\$certification" != 'present' \]; then[\s\S]*?::warning::Golden-path certification ledger[\s\S]*?alias-ledger-unreadable-intake\.mjs/
    );
    expect(publicGate.run).toMatch(
      /if ! staged_alias_guard \$warning; then\s+echo "::warning::Exact staged-build public-profile alias budgets missed on uncertified pages[\s\S]*?staged-alias-perf-intake\.mjs/
    );
  });

  it('reads certification before the browser traffic on the same runner', () => {
    const read = indexOfStep('alias-ledger');
    expect(read).toBeGreaterThan(-1);
    expect(read).toBeLessThan(indexOfStep('performance-gate'));
    expect(publicGate.env.ALIAS_LEDGER).toContain(
      'steps.alias-ledger.outputs.ledger'
    );
  });

  it('never measures the dashboard and public-profile suites at the same time', () => {
    expect(indexOfStep('performance-gate')).toBeGreaterThan(-1);
    expect(indexOfStep('public-profile-performance-gate')).toBeGreaterThan(
      indexOfStep('performance-gate')
    );
    // One suite per step, so nothing inside a step can overlap the other suite.
    expect(dashboardGate.run).not.toContain('public-profile-');
    expect(publicGate.run).not.toContain('--route-id creator-');
    expect(publicGate.run).not.toContain('lighthouse-entry-gate');
    for (const gate of gates) {
      expect(backgrounded(gate.run)).toEqual([]);
      // A step-level option that detaches the step would bring the overlap back.
      expect(
        Object.keys(gate).filter(
          key =>
            !['name', 'id', 'if', 'timeout-minutes', 'env', 'run'].includes(key)
        )
      ).toEqual([]);
    }
  });

  // Evaluates the step's `if` for one dashboard outcome. Only the operators
  // the expression uses are supported, so an unknown shape fails the test.
  const publicGateRunsAfter = outcome => {
    const expression = publicGate.if
      .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
      .replaceAll('!cancelled()', 'true')
      .replaceAll('steps.performance-gate.outcome', JSON.stringify(outcome))
      .replaceAll("'", '"')
      .replace(/(!?)==?/g, (_, not) => (not ? '!==' : '==='));
    expect(expression).toMatch(/^[\s\w"!=&|()-]+$/);
    return Function(`return (${expression});`)();
  };

  it('measures the public suite only on a build the dashboard suite passed', () => {
    expect(publicGate.if).toBe(
      "${{ !cancelled() && steps.performance-gate.outcome == 'success' }}"
    );
    expect(publicGateRunsAfter('success')).toBe(true);
    // A failed dashboard suite already blocks promotion: no alias loads.
    expect(publicGateRunsAfter('failure')).toBe(false);
    // Low-risk lanes skip both suites, as before.
    expect(publicGateRunsAfter('skipped')).toBe(false);
  });

  it('promotes only when both suites pass', () => {
    const current = steps[indexOfStep('final-current')];
    expect(steps.indexOf(current)).toBeGreaterThan(
      indexOfStep('public-profile-performance-gate')
    );
    expect(current.if).toContain(
      "(inputs.full_runtime_proof && steps.performance-gate.outcome == 'success' && steps.public-profile-performance-gate.outcome == 'success')"
    );
    expect(current.if).toContain(
      "(!inputs.full_runtime_proof && steps.performance-gate.outcome == 'skipped' && steps.public-profile-performance-gate.outcome == 'skipped')"
    );
    expect(
      workflow.jobs['promote-production'].outputs.failure_subtype
    ).toContain(
      'steps.performance-gate.outputs.failure_subtype || steps.public-profile-performance-gate.outputs.failure_subtype'
    );
  });

  // JOV-17681: overlapping the alias route groups (#29253) put three timed
  // Chromium sessions on one hosted runner. Full-runtime promotions then
  // failed the timing budgets on 20 of 33 runs, against 8 of 35 before, and
  // the step got slower. Timed alias routes are measured one at a time.
  it('measures public-profile alias routes one browser at a time', () => {
    expect(backgrounded(publicGate.run)).toHaveLength(0);
    const controller = /** @type {any} */ (
      load(
        readFileSync(
          join(root, '.github/workflows/production-controller.yml'),
          'utf8'
        )
      )
    );
    const aliasStep = Object.values(controller.jobs)
      .flatMap(job => job.steps ?? [])
      .find(
        step =>
          step.name ===
          'Gate canonical public-profile aliases on usable results'
      );
    expect(aliasStep?.run).toContain('scripts/performance-budgets-guard.ts');
    expect(backgrounded(aliasStep.run)).toHaveLength(0);
  });

  const run = (gate, failingMatch, { certify = false } = {}) => {
    const temp = mkdtempSync(join(tmpdir(), 'perf-lanes-'));
    try {
      const bin = join(temp, 'bin');
      mkdirSync(bin);
      mkdirSync(join(temp, 'apps/web'), { recursive: true });
      const stub = (name, body) => {
        writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
        chmodSync(join(bin, name), 0o755);
      };
      stub(
        'doppler',
        'while [ "$1" != "--" ]; do shift; done; shift; exec "$@"'
      );
      stub(
        'node',
        [
          'case "$1" in',
          '  *alias-gate-certified-routes.mjs) shift;',
          '    if [ -n "${CERTIFY:-}" ]; then echo certification=present; echo "blocking=$*";',
          '    else echo certification=present; echo "warning=$*"; fi; exit 0;;',
          '  *staged-alias-perf-intake.mjs) echo "intake=$*" >> "$GITHUB_OUTPUT"; exit 0;;',
          'esac',
          'echo \'{"cookies":[1]}\' > "$PERFORMANCE_AUTH_STATE_PATH"; exit 0',
        ].join('\n')
      );
      stub('jq', 'exit 0');
      stub(
        'pnpm',
        [
          'echo start >> "$MEASUREMENTS"; sleep 0.05; echo end >> "$MEASUREMENTS"',
          failingMatch ? `case "$*" in *${failingMatch}*) exit 7;; esac` : '',
          'exit 0',
        ].join('\n')
      );
      writeFileSync(join(temp, 'gate.sh'), gate.run);
      writeFileSync(join(temp, 'out'), '');
      writeFileSync(join(temp, 'measurements'), '');
      const result = spawnSync('bash', ['gate.sh'], {
        cwd: temp,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          RUNNER_TEMP: temp,
          GITHUB_RUN_ID: '1',
          GITHUB_WORKSPACE: temp,
          GITHUB_OUTPUT: join(temp, 'out'),
          MEASUREMENTS: join(temp, 'measurements'),
          DOPPLER_TOKEN: 'x',
          CERTIFY: certify ? '1' : '',
          E2E_PROD_USER_EMAIL: 'e',
          DATABASE_URL: 'd',
          PLAYWRIGHT_VERCEL_BYPASS_SECRET: 's',
          EXPECTED_COMMIT_SHA: 'a',
          PRODUCTION_DEPLOYMENT_URL_B64: Buffer.from(
            'https://jovie-abc-jovie.vercel.app'
          ).toString('base64'),
        },
      });
      return {
        ...result,
        output: readFileSync(join(temp, 'out'), 'utf8'),
        measurements: readFileSync(join(temp, 'measurements'), 'utf8')
          .trim()
          .split('\n'),
      };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  };

  it('passes each suite only when all of it passes, one measurement at a time', () => {
    const dashboard = run(dashboardGate, '');
    expect(dashboard.status).toBe(0);
    expect(dashboard.output).toMatch(/^performance_status=passed$/m);
    expect(dashboard.output).toContain(
      'authenticated_performance_status=passed'
    );
    // Authenticated budgets, then entry-route Lighthouse.
    expect(dashboard.measurements).toEqual(
      Array(2).fill(['start', 'end']).flat()
    );
    const publicProfile = run(publicGate, '', { certify: true });
    expect(publicProfile.status).toBe(0);
    expect(publicProfile.output).toMatch(/^performance_status=passed$/m);
    expect(publicProfile.measurements).toEqual(['start', 'end']);
  });

  it('warns and files a perf ticket when an uncertified alias route misses', () => {
    const result = run(publicGate, 'public-profile-tip');
    expect(result.status).toBe(0);
    expect(result.output).toMatch(/^performance_status=passed$/m);
    expect(result.output).toMatch(
      /^intake=.*--routes public-profile-listen .*public-profile-tip/m
    );
    expect(result.stdout).toContain('::warning::');
  });

  for (const { gate, failing, certify } of [
    { gate: dashboardGate, failing: 'creator-tasks', certify: false },
    { gate: publicGate, failing: 'public-profile-tip', certify: true },
    { gate: dashboardGate, failing: 'lighthouse-entry-gate', certify: false },
  ]) {
    it(`blocks promotion when ${failing} fails${certify ? ' on a certified page' : ''}`, () => {
      const result = run(gate, failing, { certify });
      expect(result.status).toBe(1);
      expect(result.output).toContain(
        'failure_subtype=exact_build_performance_failed'
      );
      expect(result.output).not.toMatch(/^performance_status=passed$/m);
      expect(result.stdout).toContain('::error::');
    });
  }
});

describe('public-profile graduation evidence', () => {
  it.each([
    [
      'its own step',
      [
        'Prove canonical navigation budgets on exact staged build',
        'Prove public-profile alias budgets on exact staged build',
      ],
      5,
    ],
    [
      'the shared step used before JOV-17681',
      ['Prove canonical navigation budgets on exact staged build'],
      4,
    ],
  ])('reads staging alias samples from %s', async (_, names, stepNumber) => {
    const at = '2026-10-20T01:00:00Z';
    const { receipt, inventoryText } = await collectAliasGraduation({
      since: '2026-10-19T00:00:00Z',
      cutoff: '2026-10-21T00:00:00Z',
      nextReviewAt: '2026-10-28T00:00:00Z',
      trackingIssue: 'JOV-8338',
      request: (path, json) => {
        if (json === false) return '';
        if (path.includes('/workflows/'))
          return [
            {
              total_count: 1,
              workflow_runs: [
                {
                  id: 1,
                  run_attempt: 1,
                  head_sha: 'a'.repeat(40),
                  created_at: at,
                  updated_at: at,
                  status: 'completed',
                  conclusion: 'failure',
                  path: '.github/workflows/production-controller.yml',
                },
              ],
            },
          ];
        return [
          {
            total_count: 1,
            jobs: [
              {
                id: 10,
                name: 'Production Release / Promote to Production',
                status: 'completed',
                conclusion: 'failure',
                completed_at: at,
                steps: names.map((name, index) => ({
                  name,
                  number: index + 4,
                  status: 'completed',
                  conclusion: 'success',
                  started_at: at,
                  completed_at: at,
                })),
              },
            ],
          },
        ];
      },
    });
    expect(receipt.windows.staging.selectedJobIds).toEqual([10]);
    expect(receipt.windows.staging).not.toHaveProperty('previousStep');
    expect(JSON.parse(inventoryText).staging.stepNumber).toBe(stepNumber);
  });
});
