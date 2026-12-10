import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  cluster,
  diffSignatures,
  normalizeMessage,
  parseLogLines,
  remediationItems,
  routeSpikes,
  signatureOf,
} from '../log-signatures.mjs';
import {
  assertSafeActions,
  buildAnomalies,
  dailySeries,
  evaluate,
  isSpike,
  oneLiner,
  planRemediations,
  project,
  projectAnomalies,
  projectTotals,
  serviceCost,
  thresholdsCrossed,
  totalCost,
} from '../spend-guard.mjs';
import {
  runStep,
  stepSource,
} from './helpers/spend-guard-workflow-harness.mjs';

const usage = {
  breakdown: {
    data: [
      {
        periodKey: '2026-10-27',
        services: [
          { name: 'Pro', category: 'subscription', cost: 0.65 },
          { name: 'Blob Advanced Operations', cost: 0.59, category: 'usage' },
        ],
      },
      {
        periodKey: '2026-10-28',
        services: [
          { name: 'Blob Advanced Operations', cost: 1.2, category: 'usage' },
          { name: 'Fluid Active CPU', cost: 0.8, category: 'usage' },
        ],
      },
    ],
  },
};

test('series ignores the Pro seat and accepts both CLI cost keys', () => {
  assert.deepEqual(
    dailySeries(usage).map(d => d.usd),
    [0.59, 2]
  );
  assert.equal(serviceCost({ effectiveCost: 3 }), 3);
  assert.equal(serviceCost({ name: 'Pro', cost: 20 }), 0);
});

test('unavailable and malformed costs never become zero usage', () => {
  for (const cost of [
    undefined,
    null,
    '',
    ' ',
    'unavailable',
    NaN,
    Infinity,
    false,
  ])
    assert.throws(
      () => serviceCost({ name: 'CDN Requests', cost }),
      /invalid cost/
    );
  assert.equal(serviceCost({ cost: '0' }), 0);
  assert.equal(serviceCost({ cost: '-1.5' }), -1.5);
  assert.equal(totalCost([]), 0);
  assert.deepEqual(projectTotals({ groupBy: { data: [] } }), {});
  assert.throws(() => totalCost(undefined), /unavailable/);
  assert.throws(() => dailySeries({}), /unavailable/);
  assert.throws(() => projectTotals({}), /unavailable/);
  assert.throws(
    () =>
      dailySeries({
        breakdown: {
          data: [
            { periodKey: '2026-11-12', services: [{ cost: 'unavailable' }] },
          ],
        },
      }),
    /invalid cost/
  );
});

test('an expired or invalid billing cycle cannot produce a healthy projection', () => {
  for (const periodEnd of ['2026-11-14', 'invalid'])
    assert.throws(
      () =>
        project({
          series: [],
          spentUsd: 80,
          budgetUsd: 100,
          periodEnd,
          now: new Date('2026-11-15T12:00:00Z'),
        }),
      /billing period/
    );
});

test('a blind guard is its own event: unavailable read, no threshold verdict, no breach remediation', () => {
  // TIM-284: seven hourly reds on a renamed CLI subcommand read as background
  // noise while spend climbed. A guard that cannot read must say so instead of
  // claiming a spend alert it never measured, and it must not reuse the
  // breach's remediation fingerprint.
  for (const env of [
    { VERCEL_TOKEN: '' },
    { FIXTURE_READ: 'error' },
    { FIXTURE_REPORT: '{"alert":"false"}' },
  ]) {
    const r = runStep('Evaluate spend', env);
    assert.equal(
      r.status,
      0,
      'the blind path reports, then a later step fails the run'
    );
    assert.match(r.output, /read_status=unavailable/);
    assert.match(r.output, /guard_status=unavailable/);
    assert.match(r.output, /alert=false/);
    assert.match(r.output, /remediation_required=\n/);
    assert.match(r.output, /guard_detail=.+No threshold was evaluated/);
    assert.equal(r.report.spentUsd, null);
    assert.equal(r.report.readStatus, 'unavailable');
    assert.equal(r.report.alert, false);
    assert.equal(r.report.guardStatus, 'unavailable');
    assert.match(r.report.message, /unknown|blind/);
  }
  const healthy = runStep('Evaluate spend');
  assert.equal(healthy.status, 0, healthy.stderr);
  assert.match(healthy.output, /read_status=success/);
  assert.match(healthy.output, /guard_status=ok/);
  assert.match(healthy.output, /alert=false/);
  assert.match(healthy.output, /remediation_required=false/);
  const drift = runStep('Evaluate spend', {
    FIXTURE_REPORT: JSON.stringify({
      alert: false,
      message: 'healthy fixture',
      budgetDrift: 'Vercel team budget drift: registry $100, live $250',
    }),
  });
  assert.equal(drift.status, 0, drift.stderr);
  assert.match(drift.output, /read_status=success/);
  assert.match(drift.output, /alert=false/);
  assert.match(drift.output, /remediation_required=true/);
  assert.match(drift.output, /remediation_detail=.*registry \$100, live \$250/);
});

test('Slack requires an available webhook, successful HTTP and the acceptance body', () => {
  for (const env of [
    { SLACK_WEBHOOK_URL: '' },
    { FIXTURE_HTTP: 'error' },
    { FIXTURE_BODY: 'invalid_payload' },
  ]) {
    const r = runStep('Notify Slack on a spend alert', env);
    assert.notEqual(r.status, 0);
    assert.match(r.output, /delivery_status=failed/);
    assert.doesNotMatch(r.output, /delivery_status=accepted/);
  }
  const accepted = runStep('Notify Slack on a spend alert');
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.output, /delivery_status=accepted/);
});

test('protection failures still reach existing notification and remediation steps', () => {
  assert.match(
    stepSource('Notify Slack on a spend alert'),
    /if: \$\{\{ !cancelled\(\) && steps.spend.outputs.alert == 'true' \}\}/
  );
  assert.match(
    stepSource('File or resolve spend remediation'),
    /if: \$\{\{ !cancelled\(\) && steps.spend.outputs.remediation_required != '' \}\}/
  );
});

test('a spend breach and a broken guard are separate reds with separate owners', () => {
  // The breach keeps its own fingerprint and Slack wording.
  assert.match(
    stepSource('File or resolve spend remediation'),
    /REMEDIATION_FINGERPRINT: vercel-spend-guard\n/
  );
  assert.match(stepSource('Notify Slack on a spend alert'), /Spend guard: /);
  // The guard's own outage is announced, filed and red on its own terms.
  assert.match(
    stepSource('Notify Slack that spend protection is blind'),
    /steps\.spend\.outputs\.guard_status == 'unavailable'/
  );
  assert.match(
    stepSource('Notify Slack that spend protection is blind'),
    /Spend guard UNAVAILABLE \(not a spend breach; owner Summer\)/
  );
  const filed = stepSource("File the guard's own failure");
  assert.match(
    filed,
    /REMEDIATION_FINGERPRINT: vercel-spend-guard-unavailable/
  );
  assert.match(filed, /owner: Summer/);
  const blind = stepSource('Fail the run when the guard itself is blind');
  assert.match(blind, /steps\.spend\.outputs\.guard_status == 'unavailable'/);
  assert.match(blind, /exit 1/);
  assert.match(blind, /Thresholds evaluated: none/);
});

test('CLI reports live budget drift and pace against the advisory target, and fails closed on blind reads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spend-provider-test-'));
  try {
    mkdirSync(join(dir, 'scripts/lib'), { recursive: true });
    mkdirSync(join(dir, 'ops/registry'), { recursive: true });
    const cli = join(dir, 'scripts/spend-guard.mjs');
    copyFileSync(new URL('../../spend-guard.mjs', import.meta.url), cli);
    const library = join(dir, 'scripts/lib/spend-guard.mjs');
    copyFileSync(new URL('../spend-guard.mjs', import.meta.url), library);
    copyFileSync(
      new URL('../vercel-cli.mjs', import.meta.url),
      join(dir, 'scripts/lib/vercel-cli.mjs')
    );
    writeFileSync(
      join(dir, 'ops/registry/vercel-projects.json'),
      '{"team":"fixture","budget":{"cycleStartDay":15},"projects":{}}'
    );
    const setRegistryCap = amountUsd =>
      writeFileSync(
        join(dir, 'ops/registry/spend.json'),
        `{"providers":[{"id":"vercel-team-usage","cap":{"amountUsd":${amountUsd}}}]}`
      );
    setRegistryCap(100);

    const provider = join(dir, 'vercel-fixture');
    writeFileSync(
      provider,
      `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes('--apply') || args.includes('PATCH')) process.exit(91);
// CLI 68 moved \`vercel usage\` under \`vercel billing usage\`. TIM-284: the guard
// must survive that rename, so the fixture refuses the old command the way the
// real CLI does.
const currentCli = process.env.FIXTURE_CLI !== 'legacy';
if (currentCli && args[0] === 'usage') {
  console.error("Error: unknown command 'usage'");
  process.exit(1);
}
if (!currentCli && args[0] === 'billing' && args[1] === 'usage') {
  console.error("Error: unknown command 'billing usage'");
  process.exit(1);
}
if (args.includes('budgets')) {
  if (process.env.FIXTURE_READ === 'budget') {
    console.log(JSON.stringify({ budget: null }));
  } else {
    console.log(JSON.stringify({ budget: { scope: 'team', amount: 250, amountUnit: 'usd' }, spend: { currentSpend: 40 } }));
  }
} else if (args.includes('--breakdown')) {
  const data = Array.from({ length: 8 }, (_, i) => ({
    periodKey: '2026-12-' + String(i + 1).padStart(2, '0'),
    services: [{ name: "CDN Requests", cost: i === 7 ? 100 : 10 }],
  }));
  console.log(JSON.stringify({ breakdown: { data } }));
} else if (args.includes('--group-by')) {
  if (process.env.FIXTURE_READ === 'project' && args.includes('2026-12-08')) process.exit(42);
  if (args.includes('--since') && args[args.indexOf('--since') + 1] === '2026-12-08') {
    console.error("Error: Billing cost data is unavailable for 2026-12-08 through 2026-12-08. This does not mean usage was zero.");
    process.exit(1);
  }
  console.log(JSON.stringify({ groupBy: { data: [] } }));
} else {
  console.log(JSON.stringify({ projects: [], deployments: [] }));
}
`,
      { mode: 0o755 }
    );
    const run = (fixtureRead, extra = {}) =>
      spawnSync(process.execPath, [cli, '--now', '2026-12-08T20:00:00Z'], {
        encoding: 'utf8',
        timeout: 5000,
        env: {
          ...process.env,
          VERCEL_BIN: provider,
          FIXTURE_READ: fixtureRead,
          VERCEL_TOKEN: 'fixture-only',
          ...extra,
        },
      });
    const healthy = run('healthy');
    assert.equal(healthy.status, 0, healthy.stderr);
    const report = JSON.parse(healthy.stdout);
    assert.equal(report.budgetUsd, 250);
    assert.equal(report.spentUsd, 40);
    assert.equal(report.registryUsd, 100);
    assert.match(report.budgetDrift, /registry \$100, live \$250/);
    assert.equal(report.paceTargetUsd, 100);
    assert.equal(report.paceProjection.ratePerDayUsd, 10);
    assert.equal(report.paceProjection.projectedPauseDate, '2026-12-14');
    assert.equal(report.projection.projectedPauseDate, null);
    assert.deepEqual(report.previousClosedDay, {
      day: '2026-12-07',
      spentUsd: 10,
    });
    assert.match(
      report.message,
      /cycle-end \$105.00.*\$100 crossing: 2026-12-14/
    );

    // The current CLI (no `usage` command) and the previous one must both read.
    const currentCli = run('healthy');
    assert.equal(currentCli.status, 0, currentCli.stderr);
    assert.equal(JSON.parse(currentCli.stdout).spentUsd, 40);
    const legacyCli = run('healthy', { FIXTURE_CLI: 'legacy' });
    assert.equal(legacyCli.status, 0, legacyCli.stderr);
    assert.equal(JSON.parse(legacyCli.stdout).spentUsd, 40);

    setRegistryCap(250);
    const reconciled = run('healthy');
    assert.equal(reconciled.status, 0, reconciled.stderr);
    const alignedReport = JSON.parse(reconciled.stdout);
    assert.equal(alignedReport.registryUsd, 250);
    assert.equal(alignedReport.budgetDrift, null);
    assert.equal(alignedReport.paceTargetUsd, 100);
    assert.deepEqual(alignedReport.paceProjection, report.paceProjection);

    for (const blindRead of ['budget', 'project']) {
      const result = run(blindRead);
      assert.notEqual(result.status, 0);
      assert.equal(result.stdout, '');
      assert.doesNotMatch(result.stderr, /fixture-only/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('thresholds alert at 50/75/90', () => {
  assert.deepEqual(thresholdsCrossed(20, 100), []);
  assert.deepEqual(thresholdsCrossed(76, 100), [50, 75]);
  assert.deepEqual(thresholdsCrossed(95, 100), [50, 75, 90]);
});
test('projection finds the pause date from the trailing rate', () => {
  const series = Array.from({ length: 7 }, (_, i) => ({
    day: `2026-10-${20 + i}`,
    usd: 5,
  }));
  const p = project({
    series,
    spentUsd: 80,
    budgetUsd: 100,
    periodEnd: '2026-11-14',
    now: new Date('2026-10-28T12:00:00Z'),
  });
  assert.equal(p.ratePerDayUsd, 5);
  assert.equal(p.projectedPauseDate, '2026-11-01');
  const calm = project({
    series: series.map(d => ({ ...d, usd: 0.5 })),
    spentUsd: 20,
    budgetUsd: 100,
    periodEnd: '2026-11-14',
    now: new Date('2026-10-28T00:00:00Z'),
  });
  assert.equal(calm.projectedPauseDate, null);
});
test('3x spike rule with an absolute floor', () => {
  assert.equal(isSpike({ current: 4, baseline: 1 }), true);
  assert.equal(isSpike({ current: 0.1, baseline: 0.01 }), false);
  const a = projectAnomalies({
    todayTotals: { web: 3, docs: 0.01 },
    baselineTotals: { web: 7, docs: 0.07 },
    hoursElapsed: 12,
  });
  assert.deepEqual(
    a.map(x => x.project),
    ['web']
  );
  const b = buildAnomalies({ docs: [1, 0, 1, 1, 0, 22], web: [3, 3, 4, 3] });
  assert.deepEqual(
    b.map(x => x.project),
    ['docs']
  );
});
test('remediation: fixes a missing ignored build, never raises a budget', () => {
  const projects = [
    { id: 'p1', name: 'jovie-docs', ignoreCommand: null, active: true },
    { id: 'p2', name: 'lyb', ignoreCommand: null, active: true },
  ];
  const actions = planRemediations({
    projects,
    policy: {
      'jovie-docs': { ignoreCommand: 'git diff --quiet HEAD^ HEAD -- .' },
    },
    watch: ['jovie-docs', 'lyb'],
    level: 75,
  });
  assert.equal(
    actions.find(a => a.action === 'set-ignored-build').autoApply,
    true
  );
  assert.ok(
    actions.some(
      a => a.action === 'report-missing-ignored-build' && a.project === 'lyb'
    )
  );
  assert.throws(
    () => assertSafeActions([{ action: 'raise-budget', reversible: true }]),
    /unsafe/
  );
  assert.throws(
    () => assertSafeActions([{ action: 'x', reversible: false }]),
    /unsafe/
  );
});
test('evaluate alerts on threshold, near-pause or anomaly and builds the one-liner', () => {
  const series = Array.from({ length: 7 }, (_, i) => ({
    day: `2026-10-${20 + i}`,
    usd: 4,
  }));
  const r = evaluate({
    budgetUsd: 100,
    spentUsd: 76,
    series,
    periodEnd: '2026-11-14',
    now: new Date('2026-10-28T00:00:00Z'),
  });
  assert.equal(r.alert, true);
  assert.equal(r.level, 75);
  assert.equal(
    evaluate({
      budgetUsd: 100,
      spentUsd: 10,
      series: series.map(d => ({ ...d, usd: 0.2 })),
      periodEnd: '2026-11-14',
      now: new Date('2026-10-28T00:00:00Z'),
    }).alert,
    false
  );
  const line = oneLiner({
    percent: 76,
    spentUsd: 76,
    budgetUsd: 100,
    projectedPauseDate: '2026-11-03',
    driver: 'jovie-eve-shadow (Blob)',
    autoFixed: ['ignored-build:jovie-docs'],
    decision: 'raise budget or accept pause',
  });
  assert.match(
    line,
    /^Vercel 76% \(\$76\/\$100\) \| pause ~2026-11-03 \| driver: jovie-eve-shadow/
  );
});
test('log signatures: normalize, cluster, new vs rising, route spikes', () => {
  assert.equal(
    normalizeMessage('fail 123 for dpl_abc123 at 2026-10-29T10:00:00Z'),
    'fail <n> for <id> at <ts>'
  );
  const lines = [1, 2, 3]
    .map(i =>
      JSON.stringify({
        type: 'log',
        data: {
          level: 'error',
          requestPath: `/api/x/${i}`,
          message: `boom ${i}`,
          timestamp: `2026-10-29T0${i}:00:00Z`,
        },
      })
    )
    .concat('{"type":"summary"}', 'garbage');
  const recs = parseLogLines(lines.join('\n'));
  assert.equal(recs.length, 3);
  const c = cluster(recs);
  assert.equal(c.length, 1);
  assert.equal(c[0].count, 3);
  assert.equal(diffSignatures(c, {}).fresh.length, 1);
  assert.equal(
    diffSignatures(c, { [c[0].signature]: 1 }, { floor: 3 }).rising.length,
    1
  );
  assert.equal(diffSignatures(c, { [c[0].signature]: 3 }).rising.length, 0);
  assert.deepEqual(
    routeSpikes({ '/a': 30, '/b': 2 }, { '/a': 3 }).map(s => s.route),
    ['/a']
  );
  assert.equal(
    remediationItems({ fresh: c, rising: [], project: 'jovie' })[0].kind,
    'new'
  );
  assert.equal(signatureOf(recs[0]), signatureOf(recs[1]));
});
