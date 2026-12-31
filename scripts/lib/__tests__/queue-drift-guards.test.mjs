import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  checkRepo,
  deriveRegistry,
  MARKER,
  parseDeclarations,
  readDeclarations,
  tightenCommands,
  trackedBaselines,
  validate,
} from '../queue-drift-guards.mjs';

// Fixture rows are built here so this file never holds a real declaration.
const row = (file, line, value, prefix = '// ') =>
  `${file}\0${line}\0${prefix}${MARKER} ${JSON.stringify(value)}`;
const reads = files => file => files[file] ?? null;

test('every tracked baseline declares its combine semantic where it is read', () => {
  assert.deepEqual(checkRepo(), []);
});

test('a baseline with no declaration fails, naming the file and the fix', () => {
  // The 2026-12-06 merge-group ejection: a PR added
  // apps/web/ui-feel-interface-rules.baseline.json and declared nothing.
  const problems = validate({
    tracked: ['apps/web/new-thing.baseline.json'],
    declarations: [],
    read: reads({}),
    exists: () => true,
  });
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /^New baseline apps\/web\/new-thing\.baseline\.json/
  );
  assert.match(problems[0], /@queue-drift-baseline/);
});

test('declarations parse from //, # and JSDoc comment lines only', () => {
  const value = { baseline: 'a.baseline.json', semantic: 'combine-safe' };
  const { declarations, problems } = parseDeclarations(
    [
      row('x.mjs', 3, value),
      row('y.yml', 9, value, '  # '),
      row('z.mjs', 4, value, ' * '),
      // A mention inside a string or prose is not a declaration.
      `w.mjs\x002\0const s = '${MARKER} ${JSON.stringify(value)}';`,
      row('bad.mjs', 1, 'x').replace('"x"', '{not json}'),
    ].join('\n')
  );
  assert.deepEqual(
    declarations.map(item => `${item.declaredIn}:${item.line}`),
    ['x.mjs:3', 'y.yml:9', 'z.mjs:4']
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^bad\.mjs:1: .* not one line of JSON/);
});

test('validation rejects duplicates, missing files, bad semantics and stray owners', () => {
  const { declarations } = parseDeclarations(
    [
      row('a.mjs', 1, {
        baseline: 'x.baseline.json',
        semantic: 'combine-safe',
      }),
      row('b.mjs', 1, { baseline: 'x.baseline.json', semantic: 'unreviewed' }),
      row('a.mjs', 2, {
        baseline: 'gone.baseline.json',
        semantic: 'combine-safe',
      }),
      row('a.mjs', 3, { baseline: 'y.baseline.json', semantic: 'exact' }),
      row('a.mjs', 4, {
        baseline: 'z.baseline.json',
        semantic: 'exact-match',
        reason: 'old',
      }),
      row('a.mjs', 5, {
        baseline: 's.baseline.json',
        semantic: 'shrink-only',
        id: 's',
        check: 'node s.mjs',
        tighten: 'node s.mjs --update',
      }),
      row('c.mjs', 1, {
        baseline: 'c.baseline.json',
        semantic: 'combine-safe',
        id: 'c',
      }),
      row('d.mjs', 1, { baseline: 'd.baseline.json', semantic: 'unreviewed' }),
    ].join('\n')
  );
  const text =
    'reads x.baseline.json gone.baseline.json y.baseline.json z.baseline.json s.baseline.json';
  const problems = validate({
    tracked: ['x.baseline.json', 'y.baseline.json'],
    declarations,
    read: reads({
      'a.mjs': text,
      'b.mjs': text,
      'c.mjs': 'c.baseline.json',
      'd.mjs': '',
    }),
    exists: path => path !== 'gone.baseline.json',
  });
  const expected = [
    /x\.baseline\.json is declared twice \(a\.mjs:1 and b\.mjs:1\)/,
    /a\.mjs:2: gone\.baseline\.json does not exist/,
    /a\.mjs:3: "semantic" must be one of/,
    /a\.mjs:4: an exact-match baseline must say "Not migrated/,
    /a\.mjs:5: "tighten" must not be a baseline rewrite/,
    /a\.mjs:5: "tighten" must use --tighten/,
    /c\.mjs:1: "id" is only for shrink-only baselines/,
    /d\.mjs:1: declare d\.baseline\.json in the file that reads it/,
  ];
  for (const pattern of expected) {
    assert.ok(
      problems.some(problem => pattern.test(problem)),
      `missing ${pattern}: ${problems.join('\n')}`
    );
  }
  assert.equal(problems.length, expected.length, problems.join('\n'));
});

test('the scan sees new baseline files and directories', () => {
  assert.deepEqual(
    trackedBaselines([
      'apps/web/new-thing.baseline.json',
      'apps/web/tests/x.baseline/a__b.tsx.json',
      'apps/web/tests/x.baseline/c.tsx.json',
      'scripts/typecheck-baseline.json',
      'apps/web/page.tsx',
      '.agents/skills/gstack/test/fixtures/eval-baselines.json',
      'docs/operations/evidence/2026-11-01-baseline.json',
    ]),
    [
      'apps/web/new-thing.baseline.json',
      'apps/web/tests/x.baseline/',
      'scripts/typecheck-baseline.json',
    ]
  );
});

test('only shrink-only guards are tightened, by a command that cannot raise a baseline', () => {
  const registry = deriveRegistry(readDeclarations().declarations);
  assert.ok(registry.length > 50, 'the scan found the declarations');
  const commands = tightenCommands(registry);
  assert.deepEqual(commands.map(item => item.id).sort(), [
    'design-noise',
    'feature-map-gaps',
    'marketing-assembler-bespoke',
    'marketing-route-source-invariants',
    'node-environment-dom-free-off-node',
    'offer-claims',
    'screen-design',
    'segment-language',
    'size-500',
    'skill-lint',
    'stat-claims',
    'test-hygiene',
  ]);
  for (const { id, tighten } of commands) {
    const guard = registry.find(item => item.id === id);
    assert.ok(guard.check, `${id}: needs a check command`);
    assert.doesNotMatch(
      tighten,
      /--update|--write-baseline|UPDATE_[A-Z_]*BASELINE/
    );
    assert.match(tighten, /--tighten|TIGHTEN_BASELINES=1/);
  }
});
