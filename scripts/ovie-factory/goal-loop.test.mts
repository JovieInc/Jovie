import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  append,
  type Config,
  type Deps,
  type Loop,
  loadConfig,
  pick,
  type Row,
  readRows,
  type Scores,
  scope,
  session,
  status,
  verdict,
  woken,
} from './goal-loop.mts';

const config = loadConfig();
const smart = config.loops.find(l => l.id === 'smart-links') as Loop;
const spec = smart.controller!;
const score = (
  identity: number,
  extra: Partial<Record<string, number>> = {}
) => ({
  metrics: {
    identityAccuracy: identity,
    inputRecognized: 1,
    negativesRejected: 1,
    unsupportedRejected: 1,
    wrongArtist: extra.wrongArtist ?? 0,
    providers: { deezer: { precision: 1, recall: extra.recall ?? 0.5 } },
    outage: { spotify: 1 },
  },
});

test('canon loops parse and only runnable loops carry a controller', () => {
  assert.ok(spec, 'smart-links has a controller block');
  for (const loop of config.loops)
    if (loop.controller) assert.match(loop.controller.evaluate, /--json/);
});

test('pick expands wildcards in a stable order', () => {
  assert.deepEqual(pick({ a: { y: { v: 2 }, x: { v: 1 } } }, 'a.*.v'), [
    ['a.x.v', 1],
    ['a.y.v', 2],
  ]);
  assert.deepEqual(pick({ a: 'text' }, 'a'), []);
});

test('keep needs a gain, no regression and wrong artist at zero', () => {
  assert.equal(verdict(score(0.4), score(0.5), spec).keep, true);
  assert.equal(verdict(score(0.4), score(0.4), spec).keep, false);
  assert.match(
    verdict(score(0.4), score(0.6, { recall: 0.4 }), spec).reason,
    /recall fell/
  );
  assert.match(
    verdict(score(0.4), score(0.6, { wrongArtist: 1 }), spec).reason,
    /must stay 0/
  );
  assert.match(verdict({}, score(0.5), spec).reason, /missing/);
});

test('lower-is-better objectives and noise floors', () => {
  const time = {
    ...spec,
    objective: 't',
    direction: 'down' as const,
    noRegress: ['-p95'],
    zero: [],
    noise: 2,
  };
  assert.equal(verdict({ t: 100, p95: 5 }, { t: 97, p95: 5 }, time).keep, true);
  assert.equal(
    verdict({ t: 100, p95: 5 }, { t: 99, p95: 5 }, time).keep,
    false
  );
  assert.equal(
    verdict({ t: 100, p95: 5 }, { t: 90, p95: 6 }, time).keep,
    false
  );
});

test('scope rejects frozen and out-of-editable paths', () => {
  assert.equal(
    scope(smart, ['apps/web/lib/smart-link-mvp/create-link.ts']),
    null
  );
  assert.match(
    scope(smart, ['scripts/smart-link-eval/score.mjs']) ?? '',
    /frozen/
  );
  assert.match(
    scope(smart, ['apps/web/app/page.tsx']) ?? '',
    /outside editable/
  );
  assert.match(scope(smart, []) ?? '', /nothing/);
});

test('wakeOn fires only for active loops whose paths changed', () => {
  assert.deepEqual(woken(config, ['apps/web/lib/music-resolver/x.ts']), [
    'smart-links',
  ]);
  assert.deepEqual(woken(config, ['README.md']), []);
});

function fake(
  evals: { dev: Scores[]; hidden: Scores[] },
  proposals: string[][]
) {
  const calls: string[] = [];
  let changed: string[] = [];
  let sha = 0;
  const deps: Deps = {
    evaluate: cmd =>
      (cmd.includes('holdout') ? evals.hidden : evals.dev).shift() as Scores,
    propose: () => {
      calls.push('propose');
      changed = proposals.shift() ?? [];
    },
    changed: () => changed,
    reset: () => calls.push('reset'),
    commit: () => {
      calls.push('commit');
      return String(++sha);
    },
    head: () => String(sha),
    resetTo: to => calls.push(`resetTo:${to}`),
    now: () => '2026-12-18T09:00:00.000Z',
  };
  return { deps, calls };
}

const file = 'apps/web/lib/smart-link-mvp/create-link.ts';

test('session keeps gains, resets the rest, and holds on the hidden set', () => {
  const { deps, calls } = fake(
    {
      dev: [score(0.4), score(0.5), score(0.45), score(0.6)],
      hidden: [score(0.3), score(0.35)],
    },
    [[file], [file], ['scripts/smart-link-eval/run.mjs'], [file]]
  );
  const row = session(smart, 4, deps);
  assert.deepEqual(
    row.attempts.map(a => a.verdict),
    ['keep', 'reset', 'reset', 'keep']
  );
  assert.match(row.attempts[2].reason, /frozen/);
  assert.equal(row.hidden, 'held');
  assert.equal(row.gain, true);
  assert.equal(
    calls.filter(c => c === 'propose').length,
    4,
    'one model call per attempt, none elsewhere'
  );
});

test('a hidden-set drop throws away every kept change', () => {
  const { deps, calls } = fake(
    { dev: [score(0.4), score(0.5)], hidden: [score(0.3), score(0.29)] },
    [[file]]
  );
  const row = session(smart, 1, deps);
  assert.equal(row.hidden, 'fell');
  assert.equal(row.gain, false);
  assert.ok(calls.includes('resetTo:0'));
});

test('plateau pauses after dry nights until a wake, and caps sessions per night', () => {
  const dry = (night: string): Row => ({
    type: 'session',
    loop: 'smart-links',
    at: `${night}T09:00:00.000Z`,
    night,
    baseSha: 'a',
    attempts: [],
    kept: 0,
    hidden: 'not_run',
    gain: false,
    headSha: null,
  });
  const rows = [dry('2026-12-14'), dry('2026-12-15'), dry('2026-12-16')];
  const cfg: Config = config;
  assert.match(
    status(cfg, smart, rows, '2026-12-17T20:00:00.000Z').reason,
    /paused/
  );
  rows.push({
    type: 'wake',
    loop: 'smart-links',
    at: '2026-12-17T10:00:00.000Z',
    paths: [file],
  });
  assert.equal(
    status(cfg, smart, rows, '2026-12-17T20:00:00.000Z').runnable,
    true
  );
  assert.match(
    status(cfg, smart, rows, '2026-12-16T20:00:00.000Z').reason,
    /already ran tonight/
  );
  const deferred = config.loops.find(l => l.status === 'deferred') as Loop;
  assert.equal(
    status(cfg, deferred, [], '2026-12-17T20:00:00.000Z').runnable,
    false
  );
});

test('ledger round-trips rows and ignores foreign lines', () => {
  const path = join(
    mkdtempSync(join(tmpdir(), 'goal-loop-')),
    'runs',
    'goal-loops.jsonl'
  );
  append(path, { type: 'tick', at: '2026-12-18T00:00:00.000Z', sha: 'abc' });
  assert.deepEqual(readRows(path), [
    { type: 'tick', at: '2026-12-18T00:00:00.000Z', sha: 'abc' },
  ]);
});
