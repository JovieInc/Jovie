// ci-lane: script-contract-vitest
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import {
  emptyState,
  mergeStates,
  pickBatch,
  recordRun,
} from '../mutation-sweep.mjs';
import { classifyProductLanes } from '../product-lane-classifier.mjs';
import {
  parseChurn,
  rankSurfaces,
  SURFACES_CONFIG_PATH,
  touchScore,
} from '../test-quality-rank.mjs';

const config = {
  churnWeight: 2,
  churnCap: 10,
  tiers: [
    { name: 'billing', weight: 100, prefixes: ['lib/billing/'] },
    { name: 'default', weight: 10, prefixes: [''] },
  ],
};

test('tier weight dominates a churny low-tier file; churn is capped', () => {
  expect(touchScore('lib/billing/a.ts', 0, config)).toBe(100);
  expect(touchScore('lib/x.ts', 500, config)).toBe(30);
});

test('rankSurfaces orders high-touch first', () => {
  const r = rankSurfaces(
    ['lib/x.ts', 'lib/billing/a.ts'],
    { 'lib/x.ts': 9 },
    config
  );
  expect(r.map(x => x.file)).toEqual(['lib/billing/a.ts', 'lib/x.ts']);
});

test('parseChurn counts only apps/web paths', () => {
  expect(
    parseChurn('apps/web/lib/a.ts\n\napps/web/lib/a.ts\nother/b.ts')
  ).toEqual({ 'lib/a.ts': 2 });
});

test('surfaces config stays on a path the trusted base classifier already maps', () => {
  const repoRoot = resolve(import.meta.dirname, '../../..');
  const config = JSON.parse(
    readFileSync(resolve(repoRoot, SURFACES_CONFIG_PATH), 'utf8')
  );
  expect(config.tiers.length).toBeGreaterThan(0);
  expect(
    readFileSync(resolve(repoRoot, 'scripts/test-quality-loop.mjs'), 'utf8')
  ).not.toContain('config/test-quality/surfaces.json');
  const receipt = classifyProductLanes([SURFACES_CONFIG_PATH]);
  expect(receipt.classifications).toEqual([
    {
      path: SURFACES_CONFIG_PATH,
      category: 'operations-tooling',
      affectedProducts: [],
      rule: 'operations-tooling',
    },
  ]);
  expect(receipt.selectedLanes).toEqual(['operations']);
  expect(() =>
    classifyProductLanes(['config/test-quality/surfaces.json'])
  ).toThrow(
    'Unmapped changed paths: config/test-quality/surfaces.json. Add an explicit product-lane rule before intake can continue.'
  );
});

test('pickBatch breaks rank ties by touch before age', () => {
  const state = emptyState();
  const picked = pickBatch(
    state,
    [
      { file: 'lib/low.ts', blob: 'a', testCount: 1, touch: 5 },
      { file: 'lib/high.ts', blob: 'b', testCount: 0, touch: 120 },
    ],
    { max: 2 }
  );
  expect(picked).toEqual(['lib/high.ts', 'lib/low.ts']);
});

import {
  aggregateByTier,
  baselineSummary,
  evaluateFloors,
  modelFingerprint,
  rearmTop,
  survivorsKilled,
} from '../test-quality-metrics.mjs';

const surfaces = { tiers: config.tiers };
const state = {
  modules: {
    'lib/billing/a.ts': {
      status: 'scored',
      valid: 100,
      killed: 60,
      survived: 40,
      durationMs: 60000,
    },
    'lib/x.ts': {
      status: 'scored',
      valid: 10,
      killed: 10,
      survived: 0,
      durationMs: 0,
    },
    'lib/y.ts': { status: 'error', valid: 0, survived: 0 },
  },
};

test('aggregateByTier weights by valid mutants and skips unscored', () => {
  const t = aggregateByTier(state, surfaces);
  expect(t.billing.score).toBe(60);
  expect(t.billing.minutes).toBe(1);
  expect(t.default.modules).toBe(1);
});

test('aggregateByTier leaves @jovie/ui sweep modules out of the web tiers', () => {
  const withUi = {
    modules: {
      ...state.modules,
      'packages/ui/atoms/badge.tsx': {
        status: 'scored',
        valid: 50,
        killed: 0,
        survived: 50,
      },
    },
  };
  expect(aggregateByTier(withUi, surfaces)).toEqual(
    aggregateByTier(state, surfaces)
  );
});

test('baselineSummary scores the whole state and counts unscored modules', () => {
  const withUi = {
    modules: {
      ...state.modules,
      'packages/ui/atoms/badge.tsx': {
        status: 'scored',
        valid: 90,
        killed: 0,
        survived: 90,
      },
      'lib/z.ts': { status: 'untested' },
    },
  };
  const s = baselineSummary(withUi, surfaces);
  expect(s.score).toBe(35);
  expect(s.counts).toEqual({ scored: 3, untested: 1, error: 1, other: 0 });
  expect(s.markdown).toContain('Overall: **35%** (70 of 200 mutants killed)');
  expect(s.markdown).toContain('| billing | 1 | 60% |');
});

test('floors only ratchet up and violations are reported', () => {
  const t = aggregateByTier(state, surfaces);
  expect(evaluateFloors(t, { billing: 70 }).violations).toEqual([
    { tier: 'billing', score: 60, floor: 70 },
  ]);
  expect(evaluateFloors(t, { billing: 10 }).next.billing).toBe(59);
  expect(evaluateFloors(t, { billing: 90 }).next.billing).toBe(90);
});

test('survivors killed counts only decreases', () => {
  expect(
    survivorsKilled({ 'lib/billing/a.ts': 50, 'lib/x.ts': 0 }, state)
  ).toBe(10);
});

test('model fingerprint is order independent and rearm marks top scored modules', () => {
  expect(modelFingerprint({ a: '1', b: '2' })).toBe(
    modelFingerprint({ b: '2', a: '1' })
  );
  const s = structuredClone(state);
  expect(
    rearmTop(
      s,
      [
        { file: 'lib/billing/a.ts' },
        { file: 'lib/y.ts' },
        { file: 'lib/x.ts' },
      ],
      2,
      '2026-11-05T00:00:00.000Z'
    )
  ).toBe(2);
  expect(s.modules['lib/billing/a.ts'].at).toBe(new Date(0).toISOString());
  expect(s.modules['lib/billing/a.ts'].rearmedAt).toBe(
    '2026-11-05T00:00:00.000Z'
  );
  expect(s.modules['lib/x.ts'].rearmedAt).toBe('2026-11-05T00:00:00.000Z');
  expect(s.modules['lib/y.ts']).toEqual(state.modules['lib/y.ts']);
});

test('successive model re-arms retain the latest request in either observation order', () => {
  const file = 'lib/billing/a.ts';
  const current = {
    ...emptyState(),
    modules: {
      [file]: {
        ...state.modules[file],
        at: '2026-11-01T00:00:00.000Z',
      },
    },
  };
  const baseline = structuredClone(current);
  rearmTop(current, [{ file }], 1, '2026-11-05T00:00:00.000Z');
  const previous = structuredClone(current);
  const latest = '2026-11-06T00:00:00.000Z';
  expect(rearmTop(current, [{ file }], 1, latest)).toBe(1);
  for (const observations of [
    [current, previous, baseline],
    [baseline, previous, current],
    [previous, current, baseline],
  ]) {
    const folded = mergeStates(...observations, previous, baseline);
    expect(folded.modules[file].rearmedAt).toBe(latest);
    expect(folded.modules[file].at).toBe(new Date(0).toISOString());
  }
});

test.each([
  ['scored', { mutants: [{ status: 'Killed' }, { status: 'Survived' }] }],
  ['error', { error: 'Stryker timed out' }],
  ['error', {}],
])(
  'a newer %s outcome retires a re-arm through repeated baseline folds',
  (status, outcome) => {
    const file = 'lib/billing/a.ts';
    const candidate = { file, blob: 'blob', testCount: 1 };
    const before = '2026-11-01T00:00:00.000Z';
    const rearmedAt = '2026-11-05T00:00:00.000Z';
    const after = '2026-11-06T00:00:00.000Z';
    const current = emptyState();
    recordRun(current, file, {
      blob: candidate.blob,
      sha: 'a'.repeat(40),
      at: before,
      durationMs: 1,
      mutants: [{ status: 'Survived' }],
    });
    const baseline = structuredClone(current);
    expect(rearmTop(current, [{ file }], 1, rearmedAt)).toBe(1);
    const pending = structuredClone(current);
    for (const observations of [
      [current, baseline],
      [baseline, current],
    ]) {
      const folded = mergeStates(...observations, baseline);
      expect(folded.modules[file].rearmedAt).toBe(rearmedAt);
      expect(
        pickBatch(folded, [candidate], {
          max: 1,
          now: Date.parse(rearmedAt),
        })
      ).toEqual([file]);
    }
    const terminal = recordRun(current, file, {
      blob: candidate.blob,
      sha: 'b'.repeat(40),
      at: after,
      durationMs: 2,
      ...outcome,
    });
    expect(terminal.status).toBe(status);
    expect(terminal).not.toHaveProperty('rearmedAt');
    expect(terminal.score).toBe(status === 'scored' ? 50 : null);
    for (const observations of [
      [current, pending, baseline],
      [pending, baseline, current],
      [baseline, current, pending],
    ]) {
      const folded = mergeStates(...observations, pending, baseline);
      expect(folded.modules[file]).toEqual(terminal);
      expect(
        pickBatch(folded, [candidate], {
          max: 1,
          now: Date.parse(after),
        })
      ).toEqual([]);
      if (status === 'error') {
        expect(
          pickBatch(folded, [candidate], {
            max: 1,
            now: Date.parse(after) + 86_400_000,
          })
        ).toEqual([file]);
      }
    }
  }
);
