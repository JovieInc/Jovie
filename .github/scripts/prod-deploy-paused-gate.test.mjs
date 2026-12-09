import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  collectPauseEvidence,
  evaluateProdDeployPausedGate,
  isProdMonitorHostname,
  isProdMonitorUrl,
  isTeamBudgetPauseActive,
  loadPolicy,
  parseGateJson,
  readSpendReportFromStdout,
  runCli,
} from './prod-deploy-paused-gate.mjs';
import {
  DEFAULT_TARGETS,
  observeProductionContinuity,
} from './production-continuity.mjs';

describe('prod deploy paused gate', () => {
  it('recognizes prod monitor hosts only', () => {
    assert.equal(isProdMonitorHostname('jov.ie'), true);
    assert.equal(isProdMonitorHostname('summer.jov.ie'), true);
    assert.equal(isProdMonitorHostname('staging.jov.ie'), false);
    assert.equal(
      isProdMonitorUrl('https://jov.ie/api/health/build-info'),
      true
    );
    assert.equal(isProdMonitorUrl('https://example.com'), false);
    assert.equal(isProdMonitorUrl('not-a-url'), false);
    assert.equal(isProdMonitorUrl(''), false);
  });

  it('treats budget exhaustion with pause enabled as prod pause', () => {
    assert.equal(
      isTeamBudgetPauseActive({
        spentUsd: 100,
        budgetUsd: 100,
        pauseEnabled: true,
      }),
      true
    );
    assert.equal(
      isTeamBudgetPauseActive({
        spentUsd: 50,
        budgetUsd: 100,
        pauseEnabled: true,
      }),
      false
    );
    assert.equal(
      isTeamBudgetPauseActive({
        spentUsd: 150,
        budgetUsd: 100,
        pauseEnabled: false,
      }),
      false
    );
  });

  it('evaluates repository variable and spend evidence', () => {
    const paused = evaluateProdDeployPausedGate({
      repoVariable: 'true',
      policy: { budget: { pause: true, amountUsd: 100 } },
    });
    assert.equal(paused.skipProdHttp, true);
    assert.equal(paused.reason, 'repository-variable');

    const budget = evaluateProdDeployPausedGate({
      spendReport: {
        schema: 'jovie.spend-guard/v1',
        spentUsd: 120,
        budgetUsd: 100,
      },
      policy: { budget: { pause: true, amountUsd: 100 } },
    });
    assert.equal(budget.skipProdHttp, true);
    assert.equal(budget.reason, 'team-budget-exhausted');

    const clear = evaluateProdDeployPausedGate({
      spendReport: {
        schema: 'jovie.spend-guard/v1',
        spentUsd: 20,
        budgetUsd: 100,
      },
      policy: { budget: { pause: true, amountUsd: 100 } },
    });
    assert.equal(clear.skipProdHttp, false);

    const overrideOn = evaluateProdDeployPausedGate({
      override: 'true',
      policy: { budget: { pause: true, amountUsd: 100 } },
    });
    assert.equal(overrideOn.reason, 'operator-override');
    assert.equal(overrideOn.skipProdHttp, true);

    const overrideOff = evaluateProdDeployPausedGate({
      override: 'false',
      repoVariable: 'true',
      policy: { budget: { pause: true, amountUsd: 100 } },
    });
    assert.equal(overrideOff.reason, 'operator-override-clear');
    assert.equal(overrideOff.skipProdHttp, false);

    const headroom = evaluateProdDeployPausedGate({
      spendReport: {
        schema: 'jovie.spend-guard/v1',
        spentUsd: 10,
        budgetUsd: 100,
      },
      policy: { budget: { pause: false, amountUsd: 100 } },
    });
    assert.equal(headroom.reason, 'budget-headroom-or-pause-disabled');

    const noEvidence = evaluateProdDeployPausedGate({
      policy: { budget: { pause: true, amountUsd: 100 } },
    });
    assert.equal(noEvidence.reason, 'no-pause-evidence');
  });

  it('parses spend-guard stdout', () => {
    const report = readSpendReportFromStdout(
      'noise\n{"schema":"jovie.spend-guard/v1","spentUsd":10,"budgetUsd":100}\n'
    );
    assert.equal(report.spentUsd, 10);
    assert.throws(() => readSpendReportFromStdout('no-json'), /empty/);
    assert.throws(
      () =>
        readSpendReportFromStdout(
          '{"schema":"jovie.wrong/v1","spentUsd":1,"budgetUsd":2}\n'
        ),
      /schema mismatch/
    );
  });

  it('loads policy and parses gate JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prod-pause-policy-'));
    try {
      const validPath = join(dir, 'valid.json');
      writeFileSync(
        validPath,
        JSON.stringify({
          schema: 'jovie.vercel-projects-policy/v1',
          team: 'jovie',
          budget: { amountUsd: 100, pause: true },
          projects: {},
        })
      );
      const policy = loadPolicy(validPath);
      assert.equal(policy.team, 'jovie');

      const invalidPath = join(dir, 'invalid.json');
      writeFileSync(
        invalidPath,
        JSON.stringify({ schema: 'wrong', team: 'jovie' })
      );
      assert.throws(
        () => loadPolicy(invalidPath),
        /invalid vercel projects policy/
      );

      const serialized = JSON.stringify({
        schema: 'jovie-prod-deploy-paused-gate/v1',
        paused: false,
      });
      assert.deepEqual(parseGateJson(serialized), {
        schema: 'jovie-prod-deploy-paused-gate/v1',
        paused: false,
      });
      assert.equal(parseGateJson(''), null);
      assert.throws(
        () => parseGateJson('{"schema":"wrong"}'),
        /schema mismatch/
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('collects spend report from env and spend-guard hook', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prod-pause-collect-'));
    try {
      const policyPath = join(dir, 'policy.json');
      writeFileSync(
        policyPath,
        JSON.stringify({
          schema: 'jovie.vercel-projects-policy/v1',
          team: 'jovie',
          budget: { amountUsd: 50, pause: true },
          projects: {},
        })
      );

      const fromEnv = collectPauseEvidence({
        policyPath,
        env: {
          PROD_DEPLOY_PAUSED_SPEND_REPORT: JSON.stringify({
            schema: 'jovie.spend-guard/v1',
            spentUsd: 60,
            budgetUsd: 50,
          }),
        },
        runSpendGuard: () => {
          throw new Error('must not run spend guard');
        },
      });
      assert.equal(fromEnv.reason, 'team-budget-exhausted');

      const fromGuard = collectPauseEvidence({
        policyPath,
        env: { VERCEL_READONLY_TOKEN: 'test-token' },
        runSpendGuard: () => ({
          schema: 'jovie.spend-guard/v1',
          spentUsd: 5,
          budgetUsd: 50,
        }),
      });
      assert.equal(fromGuard.reason, 'budget-headroom-or-pause-disabled');

      const guardFailed = collectPauseEvidence({
        policyPath,
        env: { VERCEL_TOKEN: 'test-token' },
        runSpendGuard: () => {
          throw new Error('spend guard down');
        },
      });
      assert.equal(guardFailed.reason, 'no-pause-evidence');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes CLI output and GitHub Actions outputs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'prod-pause-cli-'));
    try {
      const policyPath = join(dir, 'policy.json');
      const githubOutput = join(dir, 'output.txt');
      writeFileSync(
        policyPath,
        JSON.stringify({
          schema: 'jovie.vercel-projects-policy/v1',
          team: 'jovie',
          budget: { amountUsd: 100, pause: true },
          projects: {},
        })
      );
      const chunks = [];
      const result = await runCli({
        env: {
          PROD_DEPLOY_PAUSED_FIXTURE: JSON.stringify({ repoVariable: 'true' }),
          GITHUB_OUTPUT: githubOutput,
        },
        stdout: { write: chunk => chunks.push(String(chunk)) },
      });
      assert.equal(result.skipProdHttp, true);
      const emitted = JSON.parse(chunks.join(''));
      assert.equal(emitted.schema, 'jovie-prod-deploy-paused-gate/v1');
      const output = readFileSync(githubOutput, 'utf8');
      assert.match(output, /paused=true/);
      assert.match(output, /skip_prod_http=true/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not HTTP prod monitor URLs when pause gate is engaged', async () => {
    const requested = [];
    const fetchImpl = async url => {
      requested.push(String(url));
      return new Response('{}', { status: 200 });
    };
    const result = await observeProductionContinuity({
      prodDeployPaused: true,
      fetchImpl,
      targets: DEFAULT_TARGETS,
    });
    assert.equal(requested.length, 0);
    assert.equal(result.status, 'unhealthy');
    assert.deepEqual(result.incidentClasses, ['deployment-paused']);
  });

  it('runs the gate CLI entrypoint with fixture env', () => {
    const stdout = execFileSync(
      process.execPath,
      [new URL('./prod-deploy-paused-gate.mjs', import.meta.url).pathname],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PROD_DEPLOY_PAUSED_FIXTURE: JSON.stringify({ repoVariable: 'true' }),
          GITHUB_OUTPUT: '',
        },
      }
    );
    const parsed = JSON.parse(stdout.trim());
    assert.equal(parsed.skipProdHttp, true);
  });

  it('collects pause evidence from fixture without network', () => {
    const result = collectPauseEvidence({
      env: {
        PROD_DEPLOY_PAUSED_FIXTURE: JSON.stringify({
          repoVariable: 'true',
        }),
      },
      runSpendGuard: () => {
        throw new Error('must not reach spend guard in fixture mode');
      },
    });
    assert.equal(result.skipProdHttp, true);
  });
});
