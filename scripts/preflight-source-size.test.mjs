import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countLines,
  measure,
  parseRenames,
  raisedEntries,
} from './company-guards/size-ratchet.mjs';
import { companionChecklist } from './lib/preflight-changed.mjs';
import { tightenBaseline } from './lib/shrink-only-baseline.mjs';

const source = 'apps/web/tests/e2e/profile-visual-audit.spec.ts';
const baselinePath = 'scripts/company-guards/size-baseline.json';

const SIZE_ITEMS = [
  'source file fits company size budget',
  'source file keeps headroom under the company size cap',
];

function inspect(text, baseline = {}, status = 'modified', filename = source) {
  return companionChecklist([{ filename, status }], path => {
    if (path === baselinePath) return JSON.stringify(baseline);
    return path === filename ? text : '';
  }).filter(item => SIZE_ITEMS.includes(item.item));
}

function inspectGrowth(head, base, baseline = {}, status = 'modified') {
  return companionChecklist(
    [{ filename: source, status }],
    path => {
      if (path === baselinePath) return JSON.stringify(baseline);
      return path === source ? 'line\n'.repeat(head) : '';
    },
    path => (path === source ? 'line\n'.repeat(base) : null)
  ).filter(item => SIZE_ITEMS.includes(item.item));
}

test('preflight catches the JOV-12153 growth before pushing', () => {
  const [item] = inspect('line\n'.repeat(560), { [source]: 542 });
  assert.equal(item.done, false);
  assert.equal(item.trigger, source);
  assert.match(item.hint, /560.*542/);
  assert.match(item.hint, /exceeds 542 by 18; extract at least 18 lines/);
});

test('baselined files may stay the same size or shrink', () => {
  for (const lines of [500, 530, 542]) {
    assert.deepEqual(inspect('line\n'.repeat(lines), { [source]: 542 }), []);
  }
});

test('new code files have a 500-line budget, with or without a final newline', () => {
  for (const suffix of ['', '\n']) {
    const text = Array(489).fill('line').join('\n') + suffix;
    assert.deepEqual(inspect(text, {}, 'added'), []);
    const [item] = inspect(
      `line\n${Array(500).fill('line').join('\n')}${suffix}`,
      {},
      'added'
    );
    assert.equal(item.done, false);
    assert.match(item.hint, /501.*500/);
  }
});

test('growth below 500 is allowed even with an older smaller baseline', () => {
  assert.deepEqual(inspect('line\r\n'.repeat(500), { [source]: 480 }), []);
});

test('removed files, non-code and company-excluded paths are ignored', () => {
  const text = 'line\n'.repeat(560);
  assert.deepEqual(inspect(text, {}, 'removed'), []);
  for (const filename of [
    'docs/guide.md',
    'node_modules/example/index.ts',
    'apps/web/.next/server.js',
    'scripts/example.gen.mjs',
    'scripts/example.generated.ts',
    'scripts/example.min.js',
    'types/example.d.ts',
    'scripts/lockfile.mjs',
  ]) {
    assert.deepEqual(inspect(text, {}, 'modified', filename), []);
  }
});

test('each company-supported code extension is checked', () => {
  for (const extension of [
    'ts',
    'tsx',
    'js',
    'jsx',
    'mjs',
    'cjs',
    'py',
    'swift',
    'ex',
    'exs',
    'sh',
    'rb',
    'go',
    'rs',
  ]) {
    const [item] = inspect(
      'line\n'.repeat(501),
      {},
      'modified',
      `src/file.${extension}`
    );
    assert.equal(item.done, false, extension);
  }
});

test('files outside the changed set do not create size failures', () => {
  assert.deepEqual(
    companionChecklist([], path =>
      path === baselinePath
        ? JSON.stringify({ [source]: 542 })
        : 'line\n'.repeat(560)
    ),
    []
  );
});

test('a new scripts test listed in the planner contract list counts as wired', () => {
  const filename = 'scripts/lib/__tests__/new-planner.test.mjs';
  const wiring = list =>
    companionChecklist([{ filename, status: 'added' }], path =>
      path === 'scripts/lib/test-planner-contract-tests.mjs' ? list : ''
    ).find(item => item.item === 'new scripts test wired into a CI lane');
  assert.equal(wiring(`['${filename}',]`).done, true);
  assert.equal(wiring("['scripts/lib/__tests__/other.test.mjs',]").done, false);
});

test('size-500 budgets never rise: a raise or a new entry fails', () => {
  const base = { 'a.ts': 600, 'b.ts': 700 };
  assert.deepEqual(raisedEntries(base, base), []);
  assert.deepEqual(raisedEntries(base, { 'a.ts': 590, 'b.ts': 700 }), []);
  assert.deepEqual(raisedEntries(base, { 'b.ts': 700 }), []);
  assert.deepEqual(raisedEntries(base, { 'a.ts': 601, 'b.ts': 700 }), [
    { file: 'a.ts', base: 600, head: 601 },
  ]);
  assert.deepEqual(raisedEntries(base, { ...base, 'c.ts': 520 }), [
    { file: 'c.ts', base: null, head: 520 },
  ]);
});

test('only a git-detected rename keeps at most its old budget', () => {
  const base = { 'old.ts': 600, 'b.ts': 700 };
  const head = budget => ({ 'new.ts': budget, 'b.ts': 700 });
  const renames = parseRenames('R097\told.ts\tnew.ts\nM\tb.ts\n');
  assert.deepEqual(renames, { 'new.ts': 'old.ts' });
  assert.deepEqual(raisedEntries(base, head(600), renames), []);
  assert.deepEqual(raisedEntries(base, head(650), renames), [
    { file: 'new.ts', base: 600, head: 650 },
  ]);
  // Deleting old.ts frees no budget for an unrelated new file.
  assert.deepEqual(raisedEntries(base, head(600)), [
    { file: 'new.ts', base: null, head: 600 },
  ]);
});

test('tightening lowers to the measured size and drops small or gone files', () => {
  const baseline = { 'a.ts': 600, 'b.ts': 700, 'gone.ts': 900, 'c.ts': 800 };
  const files = {
    'a.ts': 'x\n'.repeat(550),
    'b.ts': 'x\n'.repeat(400),
    'c.ts': 'x\n'.repeat(800),
  };
  const current = measure(baseline, file => files[file] ?? null);
  assert.deepEqual(current, {
    'a.ts': 550,
    'b.ts': 0,
    'gone.ts': 0,
    'c.ts': 800,
  });
  assert.deepEqual(tightenBaseline(current, baseline).baseline, {
    'a.ts': 550,
    'c.ts': 800,
  });
  assert.equal(countLines('a\nb'), 2);
  assert.equal(countLines('a\nb\n'), 2);
});

test('growth into the last ten lines of the cap is a split, never a baseline', () => {
  // TIM-265: 499 lines passes alone and then reddens every merge group the
  // next PR joins, so the growth that creates it fails before it can queue.
  const [grown] = inspectGrowth(500, 499);
  assert.equal(grown.done, false);
  assert.equal(
    grown.item,
    'source file keeps headroom under the company size cap'
  );
  assert.match(
    grown.hint,
    /500 lines, 0 of headroom under the 500-line cap: split this file, do not baseline it/
  );

  const [entered] = inspectGrowth(492, 480);
  assert.match(entered.hint, /492 lines, 8 of headroom/);

  // Standing still inside the band is pre-existing debt, not this change's.
  assert.deepEqual(inspectGrowth(495, 495), []);
  // At exactly the cap there is no headroom to spend, so a rewrite in place
  // owes the split too: this is the case that actually cost 21 merge groups.
  const [atCap] = inspectGrowth(500, 500);
  assert.equal(atCap.done, false);
  assert.match(atCap.hint, /500 lines, 0 of headroom under the 500-line cap/);
  assert.deepEqual(inspectGrowth(498, 500), []);
  // Shrinking out of the band is the fix.
  assert.deepEqual(inspectGrowth(480, 495), []);
  assert.deepEqual(inspectGrowth(489, 495), []);
  // A baselined file carries its own budget; the band does not apply.
  assert.deepEqual(inspectGrowth(500, 499, { [source]: 520 }), []);
  // A new file landing in the band is the same poison.
  const [added] = inspectGrowth(495, 0, {}, 'added');
  assert.equal(added.done, false);
});
