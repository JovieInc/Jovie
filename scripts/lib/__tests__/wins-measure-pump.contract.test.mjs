import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { load } from 'js-yaml';
import { winSectionErrors, winStatus } from '../wins-ledger.mjs';
import {
  classifyMetric,
  dueMeasurePlan,
  evalArithmetic,
  measureDueWins,
  measureSourceConstant,
  measureWorkflowFailures,
} from '../wins-measure/index.mjs';

const merged = '2026-10-20T00:00:00Z';
const dueNow = Date.parse(merged) + 25 * 3_600_000;

const pending = (over = {}) => ({
  schema: 'jovie.win/v1',
  id: 'win-2026-10-20-sample',
  date: '2026-10-20',
  area: 'ci',
  theme: 'merge-throughput',
  claim: 'Sample pending measure',
  pendingAfter: true,
  prs: [{ repo: 'a/b', number: 1, mergedAt: merged }],
  metrics: [
    {
      name: 'ejection',
      unit: 'rate',
      better: 'lower',
      before: 0.9,
      after: 0.4,
      source: 'docs/metrics/shipping-slo-latest.json#queueEjectionRate',
      query: 'docs/metrics/shipping-slo-latest.json#queueEjectionRate',
    },
  ],
  verifyLink: 'https://example.com/run',
  receipts: [],
  ...over,
});

test('source-constant adapter classifies grep queries and evaluates arithmetic', () => {
  assert.deepEqual(
    classifyMetric({
      source: 'apps/web/lib/onboarding/handle-availability-cache.ts',
      query:
        'grep -n HANDLE_UNAVAILABLE_TTL_SECONDS apps/web/lib/onboarding/handle-availability-cache.ts',
    }),
    {
      adapter: 'source-constant',
      constant: 'HANDLE_UNAVAILABLE_TTL_SECONDS',
      file: 'apps/web/lib/onboarding/handle-availability-cache.ts',
    }
  );
  assert.equal(evalArithmetic('60 * 10'), 600);
  assert.equal(evalArithmetic('60*60 * 24'), 86_400);
  assert.throws(() => evalArithmetic('require("fs")'));
  assert.throws(() => evalArithmetic('1 +'));
});

test('measure-due: a claimed queryable win is re-measured into verified or not-reproduced', async () => {
  const win = {
    ...pending(),
    pendingAfter: undefined,
    receipts: [],
  };
  delete win.pendingAfter;
  assert.equal(winStatus(win), 'claimed');
  const plan = dueMeasurePlan([win], dueNow);
  assert.deepEqual(plan.claimed, [win.id]);
  assert.ok(plan.due.includes(win.id));
  const report = await measureDueWins([win], {
    nowMs: dueNow,
    at: '2026-10-21T12:00:00Z',
    measureJson: () => ({
      value: 0.1,
      evidence: 'docs/metrics/shipping-slo-latest.json#queueEjectionRate',
    }),
  });
  assert.equal(report.measured.length, 1);
  assert.equal(report.errors.length, 0);
  assert.equal(win.receipts.length, 1);
  assert.equal(winStatus(win), 'verified');
  // A hard regressor lands as not-reproduced with a real receipt, not silence.
  const regressor = structuredClone(pending());
  delete regressor.pendingAfter;
  const report2 = await measureDueWins([regressor], {
    nowMs: dueNow,
    at: '2026-10-21T12:00:00Z',
    measureJson: () => ({
      value: 0.95,
      evidence: 'docs/metrics/shipping-slo-latest.json#queueEjectionRate',
    }),
  });
  assert.equal(report2.measured.length, 1);
  assert.equal(report2.errors.length, 0);
  assert.equal(winStatus(regressor), 'not-reproduced');
});

test('needs-probe dues carry a paste-ready receipt proposal', () => {
  const win = pending({
    id: 'win-2026-10-20-probe2',
    metrics: [
      {
        name: 'blank flashes',
        unit: 'count',
        better: 'lower',
        before: 1,
        after: 0,
        source: 'golden-path cert walk',
        query: 'ffmpeg signalstats',
      },
    ],
  });
  const plan = dueMeasurePlan([win], dueNow);
  assert.match(
    plan.needsProbe[0].metrics[0].proposal,
    /wins-ledger\.mjs receipt --id win-2026-10-20-probe2/
  );
});

test('gh-workflow-failures counts failing runs since the merge with one read', async () => {
  assert.equal(
    classifyMetric({
      source: 'Wins Ledger workflow runs',
      query: [
        'gh',
        'run list --workflow=wins-ledger.yml --status=failure',
      ].join(' '),
    }).adapter,
    'gh-workflow-failures'
  );
  const calls = [];
  const report = await measureWorkflowFailures(
    {
      workflow: 'wins-ledger.yml',
      repo: 'JovieInc/Jovie',
      since: '2026-10-30T03:24:17Z',
    },
    {
      env: { GH_TOKEN: 'fixture' },
      runGh: async (args, opts) => {
        calls.push([args, opts]);
        assert.equal(args[0], 'api');
        assert.match(args[1], /status=failure/);
        assert.match(args[1], /created=%3E%3D2026-10-30/);
        return {
          code: 0,
          stdout: JSON.stringify({ total_count: 97 }),
          stderr: '',
          deferred: false,
        };
      },
    }
  );
  assert.equal(calls.length, 1);
  assert.equal(report.value, 97);
  assert.match(report.evidence, /total_count=97/);
  // No credential: a soft skip, not a hard error.
  await assert.rejects(
    () =>
      measureWorkflowFailures(
        { workflow: 'wins-ledger.yml', since: '2026-10-30T03:24:17Z' },
        {
          env: {},
          runGh: async () => ({
            code: 0,
            stdout: '{}',
            stderr: '',
            deferred: false,
          }),
        }
      ),
    /gh is not authenticated/
  );
});

test('source-constant reads the declaration from the tracked file', () => {
  const file = 'apps/web/lib/onboarding/handle-availability-cache.ts';
  const report = measureSourceConstant(
    { file, constant: 'HANDLE_UNAVAILABLE_TTL_SECONDS' },
    {
      readFile: () =>
        'const HANDLE_UNAVAILABLE_TTL_SECONDS = 60 * 10;\nexport const X = 1;',
    }
  );
  assert.equal(report.value, 600);
  assert.match(report.evidence, new RegExp(`${file}:1`));
});

test('the scheduled measure pass refreshes wins-latest.json and ships gh credentials', () => {
  const text = readFileSync(
    join(
      resolve(import.meta.dirname, '../../..'),
      '.github/workflows/shipping-slo.yml'
    ),
    'utf8'
  );
  const doc = /** @type {any} */ (load(text));
  const steps = doc.jobs.measure.steps;
  const measure = steps.find(
    s => s.name === 'Measure due wins into the runtime store'
  );
  assert.match(String(measure?.run ?? ''), /measure-due --store --write/);
  assert.ok(measure?.env?.GH_TOKEN, 'the measure step carries a gh token');
  const snapshot = steps.find(s => s.name === 'Open latest snapshot PR');
  assert.match(
    String(snapshot?.run ?? ''),
    /git add docs\/metrics\/wins-latest\.json/
  );
});

test('a prose source needs an explicit Probe, even with Pending: yes', () => {
  const body = (after, probe) =>
    `## Win\n- Claim: Faster\n- Area: ci\n- Theme: merge-throughput\n- Metric: wait | s | lower | 120 | ${after} | run | q query\n- Verify: https://example.com/r${probe ? '\n- Probe: run q query and read wait p50' : ''}${after === '?' ? '\n- Pending: yes' : ''}`;
  assert.ok(
    winSectionErrors(body('?', false)).some(e =>
      /name a queryable source/.test(e)
    )
  );
  assert.deepEqual(winSectionErrors(body('?', true)), []);
  assert.deepEqual(winSectionErrors(body('3', true)), []);
});
