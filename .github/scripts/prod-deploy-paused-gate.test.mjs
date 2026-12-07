import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  collectPauseEvidence,
  evaluateProdDeployPausedGate,
  isProdMonitorHostname,
  isProdMonitorUrl,
  isTeamBudgetPauseActive,
  readSpendReportFromStdout,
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
  });

  it('parses spend-guard stdout', () => {
    const report = readSpendReportFromStdout(
      'noise\n{"schema":"jovie.spend-guard/v1","spentUsd":10,"budgetUsd":100}\n'
    );
    assert.equal(report.spentUsd, 10);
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
