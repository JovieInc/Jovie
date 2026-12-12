import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildLedgerSnapshot,
  classFingerprint,
  classifyReceipts,
  DEFAULT_MIN_PRS,
  deferredSnapshot,
  EJECTING_CONCLUSIONS,
  effectiveChecks,
  failedChecksFromJobs,
  ledgerRowsForDate,
  markdownSummary,
  mergeLedgerRows,
  normalizeCheck,
  pathClassOf,
  planIssues,
  recurringClasses,
} from '../queue-ejection-ledger.mjs';

const run = (over = {}) => ({
  runId: 1,
  runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
  workflow: '.github/workflows/ci.yml',
  pr: 101,
  sha: 'a'.repeat(40),
  createdAt: '2026-12-01T00:00:00Z',
  checks: [],
  ...over,
});

test('normalizeCheck drops the rotating shard index but keeps lane identity', () => {
  assert.equal(normalizeCheck('Unit Tests (3/14)'), 'Unit Tests');
  assert.equal(normalizeCheck('Unit Tests (3/14) '), 'Unit Tests');
  assert.equal(
    normalizeCheck('ci-fast (structural web)'),
    'ci-fast (structural web)'
  );
  assert.equal(normalizeCheck('  Unit   Tests '), 'Unit Tests');
  assert.equal(normalizeCheck(null), '');
});

test('failedChecksFromJobs keeps only terminal failures, not the cascade cancels', () => {
  const checks = failedChecksFromJobs([
    { name: 'Unit Tests (3/14)', conclusion: 'failure' },
    { name: 'Unit Tests (8/14)', conclusion: 'cancelled' },
    { name: 'PR Ready', conclusion: 'failure' },
    { name: 'ci-fast', conclusion: 'timed_out' },
    { name: 'Unit Tests (2/14)', conclusion: 'success' },
    { name: 'skipped job', conclusion: 'skipped' },
    { name: 'still running', conclusion: null },
  ]);
  assert.deepEqual(checks, ['PR Ready', 'Unit Tests', 'ci-fast']);
  assert.ok(EJECTING_CONCLUSIONS.includes('failure'));
  assert.ok(!EJECTING_CONCLUSIONS.includes('cancelled'));
});

test('pathClassOf uses the first segment, and the second for monorepo containers', () => {
  assert.equal(pathClassOf([{ filename: 'scripts/lib/a.mjs' }]), 'scripts');
  assert.equal(
    pathClassOf([{ filename: 'apps/web/app/page.tsx' }]),
    'apps/web'
  );
  assert.equal(
    pathClassOf([{ filename: 'packages/api-client/x.ts' }]),
    'packages/api-client'
  );
  assert.equal(pathClassOf([{ filename: 'docs/x.md' }]), 'docs');
  assert.equal(pathClassOf([]), null);
  assert.equal(pathClassOf([{ filename: '' }]), null);
});

test('pathClassOf tie breaks lexicographically so one diff maps to one class', () => {
  assert.equal(
    pathClassOf([{ filename: 'scripts/a.mjs' }, { filename: 'docs/a.md' }]),
    'docs'
  );
  assert.equal(
    pathClassOf([{ filename: 'docs/a.md' }, { filename: 'scripts/a.mjs' }]),
    'docs'
  );
});

test('classFingerprint is stable and rejects an empty key part', () => {
  const a = classFingerprint(
    'Unit Tests',
    '.github/workflows/ci.yml',
    'scripts'
  );
  const b = classFingerprint(
    'Unit Tests',
    '.github/workflows/ci.yml',
    'scripts'
  );
  assert.equal(a, b);
  assert.match(a, /^queue-eject-[0-9a-f]{16}$/);
  assert.throws(() =>
    classFingerprint('Unit Tests', '.github/workflows/ci.yml', '')
  );
  assert.throws(() =>
    classFingerprint('Unit Tests', '.github/workflows/ci.yml', null)
  );
});

test('classifyReceipts groups on check x workflow x path-class with distinct PRs', () => {
  const receipts = [
    run({
      pr: 101,
      runId: 1,
      createdAt: '2026-12-01T00:00:00Z',
      checks: ['Unit Tests'],
    }),
    run({
      pr: 102,
      runId: 2,
      createdAt: '2026-12-02T00:00:00Z',
      checks: ['Unit Tests'],
    }),
    run({
      pr: 101,
      runId: 3,
      createdAt: '2026-12-03T00:00:00Z',
      checks: ['Unit Tests'],
    }),
    run({
      pr: 103,
      runId: 4,
      createdAt: '2026-12-04T00:00:00Z',
      checks: ['PR Ready'],
    }),
    run({
      pr: 104,
      runId: 5,
      workflow: '.github/workflows/company-guards.yml',
      createdAt: '2026-12-05T00:00:00Z',
      checks: ['Unit Tests'],
    }),
  ];
  const filesByPr = {
    101: 'scripts',
    102: 'scripts',
    103: 'docs',
    104: 'docs',
  };
  const { classes, totals } = classifyReceipts(receipts, filesByPr);
  assert.equal(classes.length, 3);
  const unitTestsScripts = classes.find(
    c => c.check === 'Unit Tests' && c.pathClass === 'scripts'
  );
  assert.equal(unitTestsScripts.failedRuns, 3);
  assert.equal(unitTestsScripts.distinctPrs, 2);
  assert.equal(unitTestsScripts.firstSeen, '2026-12-01T00:00:00Z');
  assert.equal(unitTestsScripts.lastSeen, '2026-12-03T00:00:00Z');
  const otherWorkflow = classes.find(
    c => c.workflow === '.github/workflows/company-guards.yml'
  );
  assert.ok(otherWorkflow);
  assert.notEqual(otherWorkflow.fingerprint, unitTestsScripts.fingerprint);
  assert.equal(totals.failedReceipts, 5);
  assert.equal(totals.distinctPrs, 4);
  assert.equal(totals.unattributedChecks, 0);
});

test('effectiveChecks drops umbrella reporting contexts when a lane failed', () => {
  assert.deepEqual(
    effectiveChecks([
      'PR Ready',
      'Product Lane Receipt',
      'ci-fast',
      'ci-fast (structural web)',
    ]),
    ['ci-fast (structural web)']
  );
  // Umbrella-only failures still classify on the umbrella, never vanish.
  assert.deepEqual(effectiveChecks(['PR Ready']), ['PR Ready']);
  assert.deepEqual(effectiveChecks([]), []);
  assert.deepEqual(effectiveChecks(undefined), []);
});

test('classifyReceipts files one class per underlying lane, not per reporting layer', () => {
  const receipts = [
    run({
      pr: 101,
      checks: [
        'PR Ready',
        'Product Lane Receipt',
        'ci-fast',
        'ci-fast (structural web)',
      ],
    }),
    run({
      pr: 102,
      checks: [
        'PR Ready',
        'Product Lane Receipt',
        'ci-fast',
        'ci-fast (structural web)',
      ],
    }),
    run({
      pr: 103,
      checks: [
        'PR Ready',
        'Product Lane Receipt',
        'ci-fast',
        'ci-fast (structural web)',
      ],
    }),
  ];
  const filesByPr = { 101: 'scripts', 102: 'scripts', 103: 'scripts' };
  const { classes } = classifyReceipts(receipts, filesByPr);
  assert.equal(classes.length, 1);
  assert.equal(classes[0].check, 'ci-fast (structural web)');
  assert.equal(classes[0].distinctPrs, 3);
});

test('a check with no path-class (unknown PR files) counts unattributed, not a class', () => {
  const { classes, totals } = classifyReceipts(
    [run({ pr: 999, checks: ['Unit Tests'] })],
    {}
  );
  assert.equal(classes.length, 0);
  assert.equal(totals.unattributedChecks, 1);
});

test('recurringClasses thresholds on distinct PRs and sorts by volume', () => {
  const rows = [
    { fingerprint: 'b', distinctPrs: 2, failedRuns: 2 },
    { fingerprint: 'a', distinctPrs: 3, failedRuns: 3 },
  ];
  const recurring = recurringClasses(rows, 3);
  assert.deepEqual(
    recurring.map(r => r.fingerprint),
    ['a']
  );
  assert.equal(DEFAULT_MIN_PRS, 3);
});

test('buildLedgerSnapshot exposes the metric and its share of receipts', () => {
  const receipts = [
    run({ pr: 101, checks: ['Unit Tests'] }),
    run({ pr: 102, checks: ['Unit Tests'] }),
    run({ pr: 103, checks: ['Unit Tests'] }),
    run({ pr: 101, checks: ['PR Ready'] }),
  ];
  const filesByPr = { 101: 'scripts', 102: 'scripts', 103: 'scripts' };
  const snapshot = buildLedgerSnapshot({
    receipts,
    filesByPr,
    now: Date.parse('2026-12-10T00:00:00Z'),
    ejectedPrsObserved: 10,
  });
  assert.equal(snapshot.queue_ejection_recurring_class_count, 1);
  assert.equal(snapshot.recurringClassCount, 1);
  assert.equal(snapshot.recurring.length, 1);
  assert.equal(snapshot.recurringShareOfReceipts, 0.75);
  assert.equal(snapshot.totals.ejectedPrsObserved, 10);
  assert.equal(snapshot.classes.length, 2);
  assert.equal(snapshot.threshold.minPrs, 3);
  assert.equal(snapshot.windowDays, 14);
});

test('deferredSnapshot keeps unknowns null, never zero (JOV-8082)', () => {
  const snapshot = deferredSnapshot({ reason: 'core budget below reserve' });
  assert.equal(snapshot.queue_ejection_recurring_class_count, null);
  assert.equal(snapshot.recurringClassCount, null);
  assert.equal(snapshot.recurringShareOfReceipts, null);
  assert.equal(snapshot.totals.ejectedPrsObserved, null);
  assert.equal(snapshot.deferred, 'core budget below reserve');
});

test('planIssues files exactly one issue per recurring class with the fingerprint', () => {
  const receipts = [
    run({ pr: 101, checks: ['Unit Tests'] }),
    run({ pr: 102, checks: ['Unit Tests'] }),
    run({ pr: 103, checks: ['Unit Tests'] }),
  ];
  const filesByPr = { 101: 'scripts', 102: 'scripts', 103: 'scripts' };
  const snapshot = buildLedgerSnapshot({ receipts, filesByPr });
  const issues = planIssues(snapshot);
  assert.equal(issues.length, 1);
  const issue = issues[0];
  assert.match(issue.title, /^\[queue-eject-[0-9a-f]{16}\] /);
  assert.ok(issue.title.includes('Unit Tests'));
  assert.ok(issue.title.includes('.github/workflows/ci.yml'));
  assert.ok(issue.title.includes('scripts'));
  assert.ok(issue.description.includes('DevOps (JOVI-6)'));
  assert.ok(issue.description.includes('TIM-181'));
  assert.ok(issue.description.includes('3 merge-group run'));
  assert.ok(
    issue.description.includes('docs/metrics/queue-ejection-latest.json')
  );
});

test('planIssues skips non-recurring classes (no noise issues)', () => {
  const snapshot = buildLedgerSnapshot({
    receipts: [run({ pr: 101, checks: ['Unit Tests'] })],
    filesByPr: { 101: 'scripts' },
  });
  assert.deepEqual(planIssues(snapshot), []);
});

test('ledgerRowsForDate is idempotent for the same date', () => {
  const receipts = [
    run({ pr: 101, checks: ['Unit Tests'] }),
    run({ pr: 102, checks: ['Unit Tests'] }),
    run({ pr: 103, checks: ['Unit Tests'] }),
  ];
  const filesByPr = { 101: 'scripts', 102: 'scripts', 103: 'scripts' };
  const snapshot = buildLedgerSnapshot({ receipts, filesByPr });
  const rows = ledgerRowsForDate(snapshot, '2026-12-10T08:00:00Z');
  const again = ledgerRowsForDate(snapshot, '2026-12-10T23:00:00Z');
  assert.deepEqual(rows, again);
  assert.ok(rows.every(r => r.date === '2026-12-10'));
  assert.ok(rows.every(r => r.schema === 'jovie-queue-ejection-ledger/v1'));
  const recurringRow = rows.find(r => r.recurring);
  assert.ok(recurringRow, 'the Unit Tests x scripts class is recurring');
});

test('mergeLedgerRows replaces same-date rows and preserves other dates', () => {
  const snapshot = buildLedgerSnapshot({
    receipts: [
      run({ pr: 101, checks: ['Unit Tests'] }),
      run({ pr: 102, checks: ['Unit Tests'] }),
      run({ pr: 103, checks: ['Unit Tests'] }),
    ],
    filesByPr: { 101: 'scripts', 102: 'scripts', 103: 'scripts' },
  });
  const oldRows = ledgerRowsForDate(snapshot, '2026-12-09T00:00:00Z');
  const newRows = ledgerRowsForDate(snapshot, '2026-12-10T00:00:00Z');
  const merged = mergeLedgerRows(oldRows, newRows);
  assert.equal(
    merged.filter(r => JSON.parse(r).date === '2026-12-09').length,
    oldRows.length
  );
  assert.equal(
    merged.filter(r => JSON.parse(r).date === '2026-12-10').length,
    newRows.length
  );
  const rerun = mergeLedgerRows(merged, newRows);
  assert.equal(rerun.length, merged.length);
  assert.ok(
    rerun.every(l => JSON.parse(l).schema === 'jovie-queue-ejection-ledger/v1')
  );
});

test('markdownSummary renders the classes and the metric line', () => {
  const receipts = [
    run({ pr: 101, checks: ['Unit Tests'] }),
    run({ pr: 102, checks: ['Unit Tests'] }),
    run({ pr: 103, checks: ['Unit Tests'] }),
  ];
  const filesByPr = { 101: 'scripts', 102: 'scripts', 103: 'scripts' };
  const summary = markdownSummary(
    buildLedgerSnapshot({ receipts, filesByPr, ejectedPrsObserved: 8 })
  );
  assert.ok(summary.includes('## Queue ejection signature ledger'));
  assert.ok(summary.includes('Recurring classes: 1'));
  assert.ok(summary.includes('Ejector incidents observed: 8'));
  assert.ok(summary.includes('`Unit Tests`'));
});

test('shipping-SLO collector pins pnpm and preserves unavailable versus empty data', () => {
  const workflowPath = fileURLToPath(
    new URL('../../../.github/workflows/shipping-slo.yml', import.meta.url)
  );
  const workflow = readFileSync(workflowPath, 'utf8');
  const reportPath = fileURLToPath(
    new URL('../../shipping-slo-report.mjs', import.meta.url)
  );
  const report = readFileSync(reportPath, 'utf8');
  const measureStart = workflow.indexOf(
    '      - name: Measure queue ejection signatures'
  );
  const contractTestStart = workflow.indexOf(
    '      - name: Verify queue-ejection collector contract'
  );
  const measureEnd = workflow.indexOf(
    '      - name: Publish queue-ejection stage events',
    measureStart
  );
  assert.ok(measureStart >= 0 && measureEnd > measureStart);
  assert.ok(contractTestStart >= 0 && contractTestStart < measureStart);

  const setupIndex = workflow.indexOf('      - name: Setup pnpm');
  assert.ok(setupIndex >= 0 && setupIndex < measureStart);
  assert.match(
    workflow,
    /uses: pnpm\/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6\.1\.1/
  );

  const measureStep = workflow.slice(measureStart, measureEnd);
  assert.match(
    measureStep,
    /jq -er '\.queue_ejection_recurring_class_count \| numbers'/
  );
  assert.doesNotMatch(measureStep, /\/\/ 0|\|\| echo 0/);
  assert.match(
    workflow,
    /QUEUE_EJECTION_SNAPSHOT_PATH:\s*\$\{\{\s*runner\.temp\s*\}\}\/queue-ejection\.json/
  );
  assert.match(report, /process\.env\.QUEUE_EJECTION_SNAPSHOT_PATH/);
});
