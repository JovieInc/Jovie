import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  evaluate,
  gateVerdict,
  monthlyRevenue,
  nextStep,
  parseJsonl,
  rankAccuracy,
  run,
  scoreCandidate,
} from './score.mjs';

// Fixtures are illustrative, not registry data. Names and numbers are placeholders.
const AS_OF = '2026-12-19';
const src = (date = '2026-12-10') => ({ url: 'https://example.com/a', date });

function candidate(overrides = {}) {
  return {
    id: 'alpha',
    name: 'Alpha',
    offer: 'link-in-bio',
    revenue: { amount: 30000, period: 'month', verified: true, source: src() },
    price: { min: 5, max: 12, source: src() },
    fit: { score: 3, reason: 'music link pages' },
    complaints: [{ text: 'no streaming links', ...src() }],
    unserved: [{ text: 'musicians', ...src() }],
    ...overrides,
  };
}

function experiment(overrides = {}) {
  return {
    id: 'exp-alpha-v1',
    candidate: 'alpha',
    status: 'proposed',
    proposed: '2026-12-19',
    scoreAtProposal: 70,
    outreach: { mode: 'draft' },
    ...overrides,
  };
}

const ended = (qualifiedVisitors, paidStarts, extra = {}) =>
  experiment({
    status: 'ended',
    result: { qualifiedVisitors, paidStarts, endedAt: '2026-12-27' },
    ...extra,
  });

test('monthlyRevenue normalizes month, 30d and year periods', () => {
  assert.equal(monthlyRevenue({ amount: 1200, period: 'month' }), 1200);
  assert.equal(monthlyRevenue({ amount: 1200, period: '30d' }), 1200);
  assert.equal(monthlyRevenue({ amount: 1200, period: 'year' }), 100);
  assert.equal(monthlyRevenue({ amount: 1200, period: 'week' }), null);
});

test('unsourced or undated figures and complaints fail the run', () => {
  const cases = [
    candidate({ revenue: { amount: 1, period: 'month', verified: true } }),
    candidate({ price: { min: 5, source: { url: 'https://x.test' } } }),
    candidate({ complaints: [{ text: 'slow', url: 'https://x.test' }] }),
    candidate({ complaints: [{ text: 'slow', date: '2026-12-01' }] }),
    candidate({
      unserved: [{ text: 'djs', url: 'not a url', date: '2026-12-01' }],
    }),
    candidate({ fit: { score: 3 } }),
    candidate({ complaints: [{ text: 'future', ...src('2027-01-01') }] }),
  ];
  for (const c of cases) {
    const result = run({ candidates: [c], asOf: AS_OF });
    assert.equal(result.ok, false, JSON.stringify(c));
    assert.ok(result.errors.length > 0);
  }
  assert.equal(run({ candidates: [candidate()], asOf: AS_OF }).ok, true);
});

test('paid spend and outbound without approval fail the run', () => {
  const base = { candidates: [candidate()], asOf: AS_OF };
  const paid = { date: AS_OF, source: 'exa', usd: 1, billing: 'paid' };
  assert.equal(run({ ...base, costs: [paid] }).ok, false);
  assert.equal(
    run({ ...base, costs: [{ ...paid, approval: 'JOV-1 Tim yes' }] }).ok,
    true
  );
  assert.equal(
    run({ ...base, costs: [{ ...paid, billing: 'included', date: 'today' }] })
      .ok,
    false
  );
  const send = experiment({ outreach: { mode: 'send' } });
  assert.equal(run({ ...base, experiments: [send] }).ok, false);
  assert.equal(run({ ...base, experiments: [experiment()] }).ok, true);
});

test('experiments must reference a known candidate and carry results when ended', () => {
  const base = { candidates: [candidate()], asOf: AS_OF };
  assert.equal(
    run({ ...base, experiments: [experiment({ candidate: 'beta' })] }).ok,
    false
  );
  assert.equal(
    run({ ...base, experiments: [experiment({ status: 'ended' })] }).ok,
    false
  );
  assert.equal(
    run({ ...base, experiments: [experiment(), experiment()] }).ok,
    false
  );
});

test('revenue counts only when verified and fresh', () => {
  const fresh = scoreCandidate(candidate(), AS_OF);
  const stale = scoreCandidate(
    candidate({
      revenue: {
        amount: 30000,
        period: 'month',
        verified: true,
        source: src('2026-04-20'),
      },
    }),
    AS_OF
  );
  const unverified = scoreCandidate(
    candidate({
      revenue: {
        amount: 30000,
        period: 'month',
        verified: false,
        source: src(),
      },
    }),
    AS_OF
  );
  assert.equal(fresh.revenue, 'fresh');
  assert.equal(stale.revenue, 'stale');
  assert.equal(unverified.revenue, 'missing');
  assert.ok(fresh.score > stale.score);
  assert.equal(stale.score, unverified.score);
  assert.ok(fresh.score > 0 && fresh.score <= 100);
});

test('next step follows the work queue order', () => {
  const step = (c, experiments = []) =>
    nextStep(c, scoreCandidate(c, AS_OF).revenue, experiments);
  assert.equal(step(candidate()), 'propose');
  assert.equal(step(candidate({ revenue: null })), 'verify-revenue');
  assert.equal(
    step(
      candidate({
        revenue: {
          amount: 1,
          period: 'month',
          verified: true,
          source: src('2026-04-20'),
        },
      })
    ),
    'refresh-verification'
  );
  assert.equal(step(candidate({ unserved: [] })), 'find-unserved');
  assert.equal(step(candidate(), [experiment()]), 'build:exp-alpha-v1');
  assert.equal(
    step(candidate(), [experiment({ status: 'running' })]),
    'measure:exp-alpha-v1'
  );
  assert.equal(step(candidate(), [ended(100, 3)]), 'double-down');
  assert.equal(step(candidate(), [ended(100, 2)]), 'killed');
  assert.equal(step(candidate(), [ended(40, 2)]), 'extend:exp-alpha-v1');
});

test('gate verdict uses 3 paid starts per 100 qualified visitors by default', () => {
  assert.equal(gateVerdict(experiment()), 'open');
  assert.equal(gateVerdict(ended(100, 3)), 'pass');
  assert.equal(gateVerdict(ended(200, 5)), 'fail');
  assert.equal(gateVerdict(ended(99, 10)), 'insufficient');
  assert.equal(gateVerdict(experiment({ status: 'killed' })), 'fail');
  assert.equal(
    gateVerdict(ended(50, 1, { gate: { threshold: 2, per: 50 } })),
    'fail'
  );
});

test('rank accuracy measures whether higher-scored bets passed more often', () => {
  const pass = (id, score) => ended(100, 5, { id, scoreAtProposal: score });
  const fail = (id, score) => ended(100, 0, { id, scoreAtProposal: score });
  assert.equal(rankAccuracy([pass('a', 80)]), null);
  assert.equal(rankAccuracy([pass('a', 80), fail('b', 40)]), 1);
  assert.equal(rankAccuracy([pass('a', 40), fail('b', 80)]), 0);
  assert.equal(rankAccuracy([pass('a', 60), fail('b', 60)]), 0.5);
  assert.equal(
    rankAccuracy([pass('a', 80), pass('b', 50), fail('c', 60), fail('d', 30)]),
    0.75
  );
});

test('evaluate reports cost per experiment, passes per month and the sourcing trigger', () => {
  const e = evaluate({
    experiments: [ended(100, 4), experiment({ id: 'exp-b' })],
    costs: [
      { date: AS_OF, source: 'firecrawl', usd: 0.5, billing: 'included' },
      {
        date: AS_OF,
        source: 'cloudflare-fetch',
        usd: 0.25,
        billing: 'included',
      },
    ],
  });
  assert.deepEqual(e.passedByMonth, { '2026-12': 1 });
  assert.equal(e.totalUsd, 0.75);
  assert.equal(e.costPerExperiment, 0.38);
  assert.equal(e.proposedQueue, 1);
  assert.equal(e.needsSourcing, true);
  assert.equal(evaluate({}).costPerExperiment, null);
});

test('run ranks deterministically by score then id', () => {
  const candidates = [
    candidate({ id: 'b', name: 'B' }),
    candidate({ id: 'a', name: 'A' }),
    candidate({ id: 'c', name: 'C', revenue: null }),
  ];
  const first = run({ candidates, asOf: AS_OF });
  assert.deepEqual(
    first.ranked.map(r => r.id),
    ['a', 'b', 'c']
  );
  assert.deepEqual(run({ candidates, asOf: AS_OF }), first);
});

test('parseJsonl skips blanks and comments and reports bad lines', () => {
  const { rows, errors } = parseJsonl('{"a":1}\n\n# note\n{bad\n', 'x.jsonl');
  assert.deepEqual(rows, [{ a: 1 }]);
  assert.deepEqual(errors, ['x.jsonl:4: invalid JSON']);
});

test('CLI exits 0 on clean data, 1 on a guard failure, 2 on usage', () => {
  const script = fileURLToPath(new URL('./score.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'offer-hunter-'));
  try {
    writeFileSync(
      join(dir, 'candidates.jsonl'),
      JSON.stringify(candidate()) + '\n'
    );
    const ok = spawnSync(
      process.execPath,
      [script, dir, '--as-of', AS_OF, '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).ranked[0].next, 'propose');
    writeFileSync(
      join(dir, 'costs.jsonl'),
      JSON.stringify({ date: AS_OF, source: 'exa', usd: 2, billing: 'paid' }) +
        '\n'
    );
    const bad = spawnSync(process.execPath, [script, dir, '--as-of', AS_OF], {
      encoding: 'utf8',
    });
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /outside included usage/);
    const usage = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(usage.status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
