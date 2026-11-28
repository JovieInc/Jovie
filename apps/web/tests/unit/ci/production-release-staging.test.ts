import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import * as realGhHarness from '../../../../../scripts/lib/real-gh-harness.mjs';

// JOV-7707: staging alias ownership, the typed staging receipt and the
// production release result are proven by executing the shipped
// production-release.yml shell (stub vercel/node, real gh), not by matching
// its text. OAuth retry behavior is executed in deploy-workflow.test.ts and
// the staging identity/privacy proof in its "gates staging content identity"
// cases.

const { resolveRealGh, runWithRealGh } = realGhHarness as unknown as {
  resolveRealGh: () => string | null;
  runWithRealGh: (options: {
    script: string;
    env?: Record<string, string>;
    route: (path: string) => { status?: number; body: unknown } | null;
  }) => Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
    requests: string[];
  }>;
};

type Step = {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
type Job = { needs?: string[]; if?: string; steps: Step[] };

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const release = parseYaml(
  readFileSync(
    resolve(repoRoot, '.github/workflows/production-release.yml'),
    'utf8'
  )
) as { jobs: Record<string, Job> };
const gh = resolveRealGh();
if (!gh && process.env.CI) {
  throw new Error('JOV-7707: CI must provide the real gh binary.');
}
const SHA = 'a'.repeat(40);
const NEWER = 'b'.repeat(40);
const DEPLOYMENT_ID = 'dpl_Exact123';
const DEPLOYMENT_URL = 'https://jovie-git-abc-jovie.vercel.app';
const NOW = Math.floor(Date.now() / 1000);
const b64 = (value: string) => Buffer.from(value).toString('base64');
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function job(id: string) {
  const found = release.jobs[id];
  expect(found, id).toBeDefined();
  return found as Job;
}

function step(owner: Job, name: string) {
  const found = owner.steps.find(entry => entry.name === name);
  expect(found, name).toBeDefined();
  return found as Step;
}

function workspace(stubs: Record<string, string>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'jovie-release-')));
  roots.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  mkdirSync(join(root, 'node_modules/.bin'), { recursive: true });
  for (const [path, body] of Object.entries(stubs)) {
    const target = path.includes('/') ? join(root, path) : join(bin, path);
    writeFileSync(
      target,
      `#!/bin/bash\nprintf '%s\\n' "${path} $*" >> "${root}/calls.log"\n${body}\n`,
      { mode: 0o755 }
    );
  }
  const calls = () =>
    existsSync(join(root, 'calls.log'))
      ? readFileSync(join(root, 'calls.log'), 'utf8')
      : '';
  return { root, bin, calls };
}

const readOutputs = (path: string) =>
  Object.fromEntries(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => [
        line.slice(0, line.indexOf('=')),
        line.slice(line.indexOf('=') + 1),
      ])
  ) as Record<string, string>;

// Renders ${{ }} the way Actions would for one scenario.
function render(
  script: string,
  context: {
    github?: { run_id: string; run_attempt: string };
    needs?: Record<
      string,
      { result?: string; outputs?: Record<string, string> }
    >;
    inputs?: Record<string, string>;
  }
) {
  return script.replace(
    /\$\{\{\s*([^}]+?)\s*\}\}/g,
    (_match, expression: string) => {
      const comparison = expression.match(
        /^needs\.([\w-]+)\.outputs\.(\w+) == '(\w+)'$/
      );
      if (comparison?.[1] && comparison[2])
        return String(
          context.needs?.[comparison[1]]?.outputs?.[comparison[2]] ===
            comparison[3]
        );
      const result = expression.match(/^needs\.([\w-]+)\.result$/);
      if (result?.[1]) return context.needs?.[result[1]]?.result ?? 'success';
      const output = expression.match(/^needs\.([\w-]+)\.outputs\.(\w+)$/);
      if (output?.[1] && output[2])
        return context.needs?.[output[1]]?.outputs?.[output[2]] ?? '';
      const input = expression.match(/^inputs\.(\w+)$/);
      if (input?.[1]) return context.inputs?.[input[1]] ?? '';
      if (expression === 'github.repository') return 'JovieInc/Jovie';
      if (expression === 'github.run_id') return context.github?.run_id ?? '';
      if (expression === 'github.run_attempt')
        return context.github?.run_attempt ?? '';
      return '';
    }
  );
}

const mainRoute = (sha: string) => (path: string) =>
  path.startsWith('repos/JovieInc/Jovie/commits/main')
    ? { body: { sha } }
    : null;

describe('staging alias ownership (executed)', { timeout: 60_000 }, () => {
  const alias = job('alias-staging');

  it('aliases only after canary and a current-head recheck, then proves and probes', () => {
    expect(alias.needs).toEqual([
      'deploy-staging',
      'canary-health-gate',
      'staging-head',
    ]);
    for (const condition of [
      "needs.deploy-staging.result == 'success'",
      "needs.canary-health-gate.result == 'success'",
      "needs.staging-head.outputs.is_current == 'true'",
    ])
      expect(alias.if).toContain(condition);
    const names = alias.steps.map(entry => entry.name);
    const order = [
      'Recheck main immediately before staging alias',
      'Alias verified deployment',
      'Prove staging alias owns the SHA-attested exact deployment',
      'Verify aliased staging OAuth redirect URIs',
    ].map(name => names.indexOf(name));
    expect(order.every(index => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // The canary verifies the raw preview and never the shared alias.
    expect(
      readFileSync(
        resolve(repoRoot, '.github/workflows/canary-health-gate.yml'),
        'utf8'
      )
    ).not.toContain('staging.jov.ie');
  });

  it('points staging.jov.ie at the decoded exact deployment URL', () => {
    const { root, bin, calls } = workspace({
      'node_modules/.bin/vercel': 'exit 0',
    });
    const result = spawnSync(
      'bash',
      ['-c', String(step(alias, 'Alias verified deployment').run)],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          NODE_ENV: 'test',
          DEPLOYMENT_URL_B64: b64(DEPLOYMENT_URL),
          VERCEL_ORG_ID: 'team_1',
        },
      }
    );
    expect(result.status, result.stderr).toBe(0);
    expect(calls().trim()).toBe(
      `node_modules/.bin/vercel alias set ${DEPLOYMENT_URL} staging.jov.ie --scope team_1`
    );
  });

  function prove(inspections: string[], resolvedId = DEPLOYMENT_ID) {
    const { root, bin, calls } = workspace({
      node: `printf '{"id":"${resolvedId}","url":"${DEPLOYMENT_URL}"}'`,
      'node_modules/.bin/vercel': `n=$(cat "$PWD/inspect-count" 2>/dev/null || echo 0); echo $((n + 1)) > "$PWD/inspect-count"
inspections=(${inspections.map(entry => `'${entry}'`).join(' ')})
last=$((\${#inspections[@]} - 1)); [ "$n" -gt "$last" ] && n=$last
printf '%s' "\${inspections[$n]}"`,
      sleep: 'exit 0',
    });
    const result = spawnSync(
      'bash',
      [
        '-c',
        String(
          step(
            alias,
            'Prove staging alias owns the SHA-attested exact deployment'
          ).run
        ),
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          NODE_ENV: 'test',
          DEPLOYMENT_URL_B64: b64(DEPLOYMENT_URL),
          EXPECTED_DEPLOYMENT_ID: DEPLOYMENT_ID,
          EXPECTED_COMMIT_SHA: SHA,
          VERCEL_ORG_ID: 'team_1',
        },
      }
    );
    const inspects = calls()
      .split('\n')
      .filter(line => line.startsWith('node_modules/.bin/vercel inspect'));
    return { ...result, inspects };
  }

  it('waits for the alias to serve the exact READY deployment', () => {
    const converged = prove([
      '{"id":"dpl_Previous","readyState":"READY"}',
      `{"id":"${DEPLOYMENT_ID}","readyState":"BUILDING"}`,
      `{"id":"${DEPLOYMENT_ID}","readyState":"ready"}`,
    ]);
    expect(converged.status, converged.stdout + converged.stderr).toBe(0);
    expect(converged.inspects).toHaveLength(3);
    expect(converged.inspects[0]).toBe(
      'node_modules/.bin/vercel inspect staging.jov.ie --format=json --scope team_1'
    );

    const stuck = prove(['{"id":"dpl_Previous","readyState":"READY"}']);
    expect(stuck.status).toBe(1);
    expect(stuck.inspects).toHaveLength(15);
    expect(stuck.stdout).toContain('did not converge');

    const malformed = prove(['not json']);
    expect(malformed.status).toBe(1);
  });

  it('refuses before inspecting the alias when the exact deployment does not resolve', () => {
    const other = prove(
      [`{"id":"${DEPLOYMENT_ID}","readyState":"READY"}`],
      'dpl_Other'
    );
    expect(other.status).toBe(1);
    expect(other.inspects).toEqual([]);
  });
});

describe.skipIf(!gh)(
  'typed staging receipt (executed)',
  { timeout: 60_000 },
  () => {
    const receiptJob = job('staging-deployment-receipt');

    it('is written only after a current alias and never mutates production', () => {
      expect(receiptJob.needs).toEqual([
        'deploy-staging',
        'alias-staging',
        'staging-golden-path-gate',
      ]);
      // Founder rule (2026-11-28): no receipt, so no production promotion,
      // unless the Golden Path walk passed on this SHA or an audited repair
      // bypass applied.
      for (const condition of [
        "needs.alias-staging.result == 'success'",
        "needs.alias-staging.outputs.is_current == 'true'",
        "needs.staging-golden-path-gate.result == 'success'",
        "needs.staging-golden-path-gate.outputs.decision == 'pass'",
        "needs.staging-golden-path-gate.outputs.decision == 'bypass'",
      ])
        expect(receiptJob.if).toContain(condition);
      const upload = step(
        receiptJob,
        'Upload exact staging deployment receipt'
      );
      expect(upload.with).toMatchObject({
        name: 'staging-deployment-${{ inputs.expected_sha }}',
        'if-no-files-found': 'error',
      });
      const runs = receiptJob.steps.map(entry => entry.run ?? '').join('\n');
      expect(runs).not.toMatch(/vercel (?:promote|rollback)/);
    });

    it('classifies the generation as current or superseded after mutation', async () => {
      const classify = String(
        step(receiptJob, 'Classify staging generation after mutation').run
      );
      for (const [main, outcome] of [
        [SHA, 'current'],
        [NEWER, 'superseded_after_mutation'],
      ] as const) {
        const { root, bin } = workspace({
          git: `if [ "$1" = ls-remote ]; then printf '%s\\trefs/heads/main\\n' '${main}'; exit 0; fi\nexit 1`,
        });
        const output = join(root, 'output');
        writeFileSync(output, '');
        const result = await runWithRealGh({
          script: classify,
          env: {
            PATH: `${bin}:${process.env.PATH ?? ''}`,
            GITHUB_OUTPUT: output,
            GITHUB_WORKSPACE: repoRoot,
            GITHUB_REPOSITORY: 'JovieInc/Jovie',
            EXPECTED_COMMIT_SHA: SHA,
            RESOLVE_MAIN_BUDGET_SECONDS: '0',
            RESOLVE_MAIN_RETRY_SECONDS: '0',
          },
          route: mainRoute(main),
        });
        expect(result.code, result.stderr).toBe(0);
        expect(readOutputs(output).staging_refresh_outcome).toBe(outcome);
      }
      const { bin } = workspace({ git: 'exit 1' });
      const unresolved = await runWithRealGh({
        script: classify,
        env: {
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          GITHUB_OUTPUT: '/dev/null',
          GITHUB_WORKSPACE: repoRoot,
          GITHUB_REPOSITORY: 'JovieInc/Jovie',
          RESOLVE_MAIN_BUDGET_SECONDS: '0',
          RESOLVE_MAIN_RETRY_SECONDS: '0',
        },
        route: () => null,
      });
      expect(unresolved.code).not.toBe(0);
    });

    it.each([
      [100, 'within_target'],
      [300, 'over_target'],
      [700, 'breach'],
    ])(
      'writes a terminal typed receipt with the %is latency SLO state',
      async (latency, sloState) => {
        const { root, bin } = workspace({
          // GNU date semantics for `date -u -d <iso> +%s`.
          date: `case "$*" in *-d*) echo ${NOW - latency} ;; '-u +%s') echo ${NOW} ;; *) /bin/date "$@" ;; esac`,
          git: `if [ "$1" = ls-remote ]; then printf '%s\\trefs/heads/main\\n' '${NEWER}'; exit 0; fi\nexit 1`,
        });
        const output = join(root, 'output');
        writeFileSync(output, '');
        const result = await runWithRealGh({
          script: render(
            String(
              step(receiptJob, 'Write typed staging deployment receipt').run
            ),
            { github: { run_id: '1234', run_attempt: '2' } }
          ),
          env: {
            PATH: `${bin}:${process.env.PATH ?? ''}`,
            GITHUB_OUTPUT: output,
            GITHUB_WORKSPACE: repoRoot,
            RUNNER_TEMP: root,
            GITHUB_REPOSITORY: 'JovieInc/Jovie',
            RESOLVE_MAIN_BUDGET_SECONDS: '0',
            RESOLVE_MAIN_RETRY_SECONDS: '0',
            DEPLOYMENT_URL_B64: b64(DEPLOYMENT_URL),
            EXPECTED_COMMIT_SHA: SHA,
            EXPECTED_DEPLOYMENT_ID: DEPLOYMENT_ID,
            STAGING_REFRESH_OUTCOME: 'current',
            SOURCE_CI_COMPLETED_AT: '2026-10-03T00:00:00Z',
            SOURCE_CI_RUN_ATTEMPT: '1',
            SOURCE_CI_RUN_ID: '77',
            GOLDEN_PATH_DECISION: 'pass',
            GOLDEN_PATH_FAILING_STEP: '',
            GOLDEN_PATH_REPAIR_ISSUE: '',
            GOLDEN_PATH_RUN_URL:
              'https://github.com/JovieInc/Jovie/actions/runs/1234',
          },
          route: mainRoute(NEWER),
        });
        expect(result.code, result.stderr).toBe(0);
        const receipt = JSON.parse(
          readFileSync(join(root, 'staging-deployment-receipt.json'), 'utf8')
        );
        expect(receipt).toMatchObject({
          schema: 'jovie-staging-deployment/v1',
          state: 'current',
          terminal: true,
          sha: SHA,
          currentMainSha: NEWER,
          deploymentId: DEPLOYMENT_ID,
          deploymentUrl: DEPLOYMENT_URL,
          alias: 'staging.jov.ie',
          environment: 'preview',
          sourceCiRunId: '77',
          sourceCiRunAttempt: '1',
          controllerRunId: '1234',
          controllerRunAttempt: '2',
          latencySeconds: latency,
          sloState,
          exactIdentity: 'passed',
          routeSmoke: 'passed',
          privacy: 'robots-block-all-and-http-noindex',
          goldenPath: {
            sha: SHA,
            decision: 'pass',
            runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1234',
          },
        });
        expect(readOutputs(output)).toMatchObject({
          deployed: 'true',
          deployment_id: DEPLOYMENT_ID,
          slo_state: sloState,
        });
      }
    );
  }
);

describe.skipIf(!gh)(
  'production release result (executed)',
  { timeout: 60_000 },
  () => {
    const resultJob = job('release-result');
    const resultStep = step(resultJob, 'Resolve release result');
    type Needs = Record<
      string,
      { result?: string; outputs?: Record<string, string> }
    >;
    const green: Needs = {
      'release-head': { outputs: { is_current: 'true' } },
      'staging-head': { outputs: { is_current: 'true' } },
      'alias-staging': { outputs: { is_current: 'true' } },
      'production-head': { outputs: { is_current: 'true' } },
      'promote-production': {
        outputs: {
          promotion_sha: SHA,
          production_deployment_id: 'dpl_Prod1',
          production_deployment_url_b64: b64(
            'https://jovie-abc123-jovie.vercel.app'
          ),
        },
      },
      'sentry-error-gate': { outputs: { gate_status: 'passed' } },
      'production-oauth-gate': { outputs: { gate_status: 'passed' } },
      'rollback-production': { result: 'skipped' },
    };

    async function resolveResult(
      overrides: Needs = {},
      stagingVerified = 'true'
    ) {
      const needs: Needs = { ...green };
      for (const [id, value] of Object.entries(overrides))
        needs[id] = {
          ...needs[id],
          ...value,
          outputs: { ...needs[id]?.outputs, ...value.outputs },
        };
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'jovie-result-')));
      roots.push(root);
      const output = join(root, 'output');
      writeFileSync(output, '');
      const promote = needs['promote-production']?.outputs ?? {};
      const result = await runWithRealGh({
        script: render(String(resultStep.run), {
          needs,
          inputs: { staging_verified: stagingVerified },
        }),
        env: {
          GITHUB_OUTPUT: output,
          GITHUB_WORKSPACE: repoRoot,
          EXPECTED_SHA: SHA,
          PROMOTION_SHA: promote.promotion_sha ?? '',
          PRODUCTION_DEPLOYMENT_ID: promote.production_deployment_id ?? '',
          PRODUCTION_DEPLOYMENT_URL_B64:
            promote.production_deployment_url_b64 ?? '',
          PREVIOUS_PRODUCTION_DEPLOYMENT_ID: 'dpl_Prev',
        },
        route: mainRoute(NEWER),
      });
      return { ...result, outputs: readOutputs(output) };
    }

    it('runs for every production release and reads every release job', () => {
      expect(resultJob.if).toBe(
        "${{ always() && inputs.release_mode == 'production' }}"
      );
      const script = String(resultStep.run);
      // Ordering only: the receipt's verdict reaches this job as
      // inputs.staging_verified from the controller.
      const orderingOnly = ['staging-deployment-receipt'];
      expect(resultJob.needs).toEqual(expect.arrayContaining(orderingOnly));
      for (const need of resultJob.needs ?? [])
        if (!orderingOnly.includes(need))
          expect(script, need).toContain(`needs.${need}.`);
    });

    it('releases an exactly promoted, fully gated, staging-verified generation', async () => {
      const released = await resolveResult();
      expect(released.code, released.stdout + released.stderr).toBe(0);
      expect(released.outputs).toMatchObject({
        released: 'true',
        superseded_before_promotion: 'false',
      });
      // A newer main does not erase the completed older generation.
      expect(released.stdout).toContain('preserving released=true');
    });

    it('never releases without the exact staging receipt', async () => {
      const unverified = await resolveResult({}, 'false');
      expect(unverified.code).toBe(1);
      expect(unverified.outputs.released).toBe('false');
      const supersededUnverified = await resolveResult(
        { 'production-head': { outputs: { is_current: 'false' } } },
        'false'
      );
      expect(supersededUnverified.code).toBe(1);
      const supersededVerified = await resolveResult({
        'production-head': { outputs: { is_current: 'false' } },
      });
      expect(supersededVerified.code).toBe(0);
      expect(supersededVerified.outputs.superseded_before_promotion).toBe(
        'true'
      );
      expect(supersededVerified.outputs.released).toBe('false');
    });

    it('never lets supersession mask failed release work', async () => {
      const masked = await resolveResult({
        'staging-head': { outputs: { is_current: 'false' } },
        'canary-health-gate': { result: 'failure' },
      });
      expect(masked.code).toBe(1);
      const aliasMasked = await resolveResult({
        'alias-staging': { outputs: { is_current: 'false' } },
        'attest-staging-build': { result: 'failure' },
      });
      expect(aliasMasked.code).toBe(1);
      const superseded = await resolveResult({
        'release-head': { outputs: { is_current: 'false' } },
      });
      expect(superseded.code).toBe(0);
      expect(superseded.outputs.superseded_before_promotion).toBe('true');
    });

    it('rolls back only on a confirmed gate failure and never reports it released', async () => {
      const restored = await resolveResult({
        'sentry-error-gate': { outputs: { gate_status: 'failed' } },
        'rollback-production': {
          result: 'success',
          outputs: { rolled_back: 'true' },
        },
      });
      expect(restored.code).toBe(1);
      expect(restored.stdout).toContain(
        'exact previous deployment was restored'
      );
      const notRestored = await resolveResult({
        'production-oauth-gate': { outputs: { gate_status: 'failed' } },
        'rollback-production': { result: 'failure' },
      });
      expect(notRestored.code).toBe(1);
      expect(notRestored.stdout).toContain('rollback did not complete');
      const uncertainRollback = await resolveResult({
        'sentry-error-gate': {
          result: 'failure',
          outputs: { gate_status: 'errored' },
        },
        'rollback-production': { result: 'success' },
      });
      expect(uncertainRollback.code).toBe(1);
      expect(uncertainRollback.stdout).toContain('must never trigger rollback');
      const strayRollback = await resolveResult({
        'rollback-production': { result: 'success' },
      });
      expect(strayRollback.code).toBe(1);
      for (const outcome of [
        restored,
        notRestored,
        uncertainRollback,
        strayRollback,
      ])
        expect(outcome.outputs.released).toBe('false');
    });

    it('requires every production gate and an exact immutable deployment', async () => {
      // The public-profile alias gate runs after release-result, beside
      // post-deploy smoke, and blocks production-verified instead.
      for (const gate of ['migrate-production', 'promote-production']) {
        const failed = await resolveResult({ [gate]: { result: 'failure' } });
        expect(failed.code, gate).toBe(1);
        expect(failed.outputs.released, gate).toBe('false');
      }
      const aliasUrl = await resolveResult({
        'promote-production': {
          outputs: { production_deployment_url_b64: b64('https://jov.ie') },
        },
      });
      expect(aliasUrl.code).toBe(1);
      const noId = await resolveResult({
        'promote-production': {
          outputs: { production_deployment_id: 'unknown' },
        },
      });
      expect(noId.code).toBe(1);
    });
  }
);

// Founder rule (2026-11-28): "the golden path being green should be a blocker
// to a deployment." Production only promotes a SHA that has a staging receipt,
// and the receipt exists only when the Golden Path walk passed on staging
// serving that exact SHA, or an audited repair bypass applied.
describe('Golden Path staging gate wiring', () => {
  const walk = job('staging-golden-path-walk');
  const gate = job('staging-golden-path-gate');
  const controller = readFileSync(
    join(repoRoot, '.github/workflows/production-controller.yml'),
    'utf8'
  );
  const stagingController = readFileSync(
    join(repoRoot, '.github/workflows/staging-controller.yml'),
    'utf8'
  );

  it('walks staging with the shared script, bound to the candidate SHA, after the alias is current', () => {
    expect(walk.needs).toEqual(['deploy-staging', 'alias-staging']);
    expect(walk.if).toContain("inputs.release_mode == 'staging'");
    expect(walk.if).toContain(
      "needs.alias-staging.outputs.is_current == 'true'"
    );
    expect(walk.environment).toBe('Preview – jovie');
    const run = step(
      walk,
      'Walk homepage, signup and paid Stripe TEST checkout on staging'
    );
    expect(String(run.run)).toContain('run-staging-golden-path-walk.sh');
    expect(run.env).toMatchObject({
      WALK_STEPS: 'surface,signup-shell,claim-checkout',
      WALK_EXPECTED_SHA: '${{ inputs.expected_sha }}',
      STRIPE_SECRET_KEY: '${{ secrets.STRIPE_SECRET_KEY }}',
      STRIPE_WEBHOOK_SECRET: '${{ secrets.STRIPE_WEBHOOK_SECRET }}',
    });
  });

  it('gates on the walk and is red only when blocked; every outcome is recorded', () => {
    expect(gate.needs).toEqual(['staging-golden-path-walk']);
    expect(gate.if).toContain(
      "needs.staging-golden-path-walk.result == 'failure'"
    );
    const run = step(gate, 'Decide the Golden Path gate');
    expect(String(run.run)).toContain('scripts/golden-path-staging-gate.mjs');
    expect(run.env).toMatchObject({
      LINEAR_API_KEY: '${{ secrets.LINEAR_API_KEY }}',
    });
    const upload = step(gate, 'Upload gate decision and bypass audit');
    expect(upload.if).toContain('always()');
  });

  it('writes no receipt for a blocked or missing decision', () => {
    const receiptJob = job('staging-deployment-receipt');
    const write = String(
      step(receiptJob, 'Write typed staging deployment receipt').run
    );
    expect(write).toContain('GOLDEN_PATH_DECISION" == pass');
    expect(write.indexOf('GOLDEN_PATH_DECISION')).toBeLessThan(
      write.indexOf('jovie-staging-deployment/v1')
    );
  });

  it('keeps production-controller from authorizing a receipt without a Golden Path verdict', () => {
    expect(controller).toContain('.goldenPath.sha == $sha');
    expect(controller).toContain('.goldenPath.decision == "pass"');
    expect(controller).toContain('.goldenPath.decision == "bypass"');
  });

  it('reports a blocked gate as the staging failure and a superseded walk as neutral', () => {
    expect(stagingController).toContain(
      'GOLDEN_PATH_DECISION: "${{ needs.staging-release.outputs.staging_gate_decision }}"'
    );
    expect(stagingController).toContain('"$GOLDEN_PATH_DECISION" = blocked');
    expect(stagingController).toContain('"$GOLDEN_PATH_DECISION" = superseded');
  });
});
