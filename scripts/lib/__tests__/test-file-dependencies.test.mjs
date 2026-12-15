import assert from 'node:assert/strict';
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  directDependencies,
  testDependencies,
  testsAffectedBy,
} from '../test-file-dependencies.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'test-deps-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

test('follows imports and file reads, by URL or by repo path', () => {
  const root = fixture({
    'scripts/a/a.test.mjs': [
      "import { x } from './lib.mjs';",
      "readFileSync(new URL('../../apps/web/constants.ts', import.meta.url));",
      "readFileSync(join(ROOT, 'docs/guide.md'));",
      "const ignored = 'scripts/a/missing.mjs';",
    ].join('\n'),
    'scripts/a/lib.mjs': "export * from '../b/deep.mjs'; const n = 'node:fs';",
    'scripts/b/deep.mjs': "import('./leaf.cjs');",
    'scripts/b/leaf.cjs': "require('./never.cjs');",
    'apps/web/constants.ts': 'export const T = 1;',
    'docs/guide.md': '# guide',
  });
  try {
    assert.deepEqual(
      [...testDependencies('scripts/a/a.test.mjs', root)].sort(),
      [
        'apps/web/constants.ts',
        'docs/guide.md',
        'scripts/a/a.test.mjs',
        'scripts/a/lib.mjs',
        'scripts/b/deep.mjs',
        'scripts/b/leaf.cjs',
      ]
    );
    assert.deepEqual(
      [...directDependencies('scripts/a/lib.mjs', root)],
      ['scripts/b/deep.mjs']
    );
    assert.deepEqual(
      testsAffectedBy(
        ['scripts/a/a.test.mjs', 'scripts/b/other.test.mjs'],
        ['apps/web/constants.ts'],
        root
      ),
      ['scripts/a/a.test.mjs']
    );
    assert.deepEqual(testsAffectedBy(['scripts/a/a.test.mjs'], [], root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a quoted root file and a same-directory ./file match without a deeper slash', () => {
  const root = fixture({
    'DESIGN.md': '# design',
    'scripts/agent-context/design-sections.json': '{}\n',
    'scripts/agent-context/helper.mjs': 'export {};\n',
    'scripts/agent-context/check.test.mjs': [
      "readFileSync(resolve(root, 'DESIGN.md'), 'utf8');",
      "readFileSync(new URL('./design-sections.json', import.meta.url), 'utf8');",
      "const mentioned = 'helper.mjs';",
      "const skipped = 'NOT-A-FILE.md';",
    ].join('\n'),
  });
  try {
    assert.deepEqual(
      [
        ...testDependencies('scripts/agent-context/check.test.mjs', root),
      ].sort(),
      [
        'DESIGN.md',
        'scripts/agent-context/check.test.mjs',
        'scripts/agent-context/design-sections.json',
      ]
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the funnel rubric contract depends on the lead DM template (#20922)', () => {
  assert.ok(
    testDependencies('scripts/funnel-judge/rubric.test.mjs', process.cwd()).has(
      'apps/web/lib/leads/constants.ts'
    )
  );
});

test('one selection parses shared cyclic imports once and preserves grouped input order', t => {
  const root = fixture({
    'scripts/a.test.mjs': "import './shared.mjs';",
    'scripts/b.test.mjs': "import './shared.mjs';",
    'scripts/shared.mjs':
      "import './cycle.mjs'; readFileSync('docs/guide.md');",
    'scripts/cycle.mjs': "import './shared.mjs';",
    'docs/guide.md': '# guide',
  });
  let sharedReads = 0;
  let sharedVisits = 0;
  const read = fs.readFileSync;
  const exists = fs.existsSync;
  t.mock.method(fs, 'readFileSync', (file, options) => {
    if (String(file) === join(root, 'scripts/shared.mjs')) sharedReads++;
    return read(file, options);
  });
  t.mock.method(fs, 'existsSync', file => {
    if (String(file) === join(root, 'scripts/shared.mjs')) sharedVisits++;
    return exists(file);
  });
  syncBuiltinESMExports();
  try {
    const tests = [
      'scripts/b.test.mjs scripts/missing.test.mjs',
      'scripts/a.test.mjs',
      'scripts/b.test.mjs',
    ];
    assert.deepEqual(testsAffectedBy(tests, ['docs/guide.md'], root), tests);
    assert.equal(sharedReads, 1);
    assert.equal(sharedVisits, 1);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(root, { recursive: true, force: true });
  }
});

test('reverse reachability preserves cycles, terminal reads, missing tests and grouped order', () => {
  const root = fixture({
    'scripts/a.test.mjs': "import './cycle-a.mjs';",
    'scripts/b.test.mjs': "import './cycle-b.mjs';",
    'scripts/cycle-a.mjs': "import './cycle-b.mjs'; import './branch.mjs';",
    'scripts/cycle-b.mjs': "import './cycle-a.mjs';",
    'scripts/branch.mjs':
      "readFileSync('docs/shared.md'); import './node_modules/vendor.mjs';",
    'scripts/node_modules/vendor.mjs': "readFileSync('docs/ignored.md');",
    'scripts/terminal.test.mjs': "readFileSync('./terminal.json');",
    'scripts/terminal.json': '{"path":"docs/ignored.md"}',
    'docs/shared.md': '# shared',
    'docs/ignored.md': '# not followed',
  });
  const grouped = 'scripts/b.test.mjs scripts/missing.test.mjs';
  const tests = [
    grouped,
    'scripts/a.test.mjs',
    'scripts/terminal.test.mjs',
    grouped,
  ];
  try {
    for (const [changed, expected] of [
      [['docs/shared.md'], [grouped, 'scripts/a.test.mjs', grouped]],
      [['scripts/cycle-b.mjs'], [grouped, 'scripts/a.test.mjs', grouped]],
      [['scripts/a.test.mjs'], ['scripts/a.test.mjs']],
      [['scripts/terminal.json'], ['scripts/terminal.test.mjs']],
      [['scripts/missing.test.mjs'], [grouped, grouped]],
      [['docs/ignored.md'], []],
      [['scripts/node_modules/vendor.mjs'], []],
      [['docs/shared.md', 'scripts/terminal.json'], tests],
    ]) {
      assert.deepEqual(testsAffectedBy(tests, changed, root), expected);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('separate selections reread changed modules and newly created or removed input files', () => {
  const root = fixture({
    'scripts/a.test.mjs': "import './shared.mjs';",
    'scripts/shared.mjs': "readFileSync('docs/old.md');",
    'docs/old.md': '# old',
    'docs/new.md': '# new',
  });
  const tests = ['scripts/a.test.mjs'];
  try {
    assert.deepEqual(testsAffectedBy(tests, ['docs/old.md'], root), tests);
    writeFileSync(
      join(root, 'scripts/shared.mjs'),
      "readFileSync('docs/new.md'); readFileSync('docs/later.md');"
    );
    assert.deepEqual(testsAffectedBy(tests, ['docs/old.md'], root), []);
    assert.deepEqual(testsAffectedBy(tests, ['docs/new.md'], root), tests);
    assert.ok(!testDependencies(tests[0], root).has('docs/later.md'));
    writeFileSync(join(root, 'docs/later.md'), '# later');
    assert.deepEqual(testsAffectedBy(tests, ['docs/later.md'], root), tests);
    rmSync(join(root, 'docs/later.md'));
    assert.deepEqual(testsAffectedBy(tests, ['docs/later.md'], root), []);
    assert.ok(!testDependencies(tests[0], root).has('docs/later.md'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a named directory selects tests for files added under it (#28610)', () => {
  const root = fixture({
    'scripts/a/registration.test.mjs': [
      "import { stories } from './data.mjs';",
      "const FEATURES = 'apps/web/components/features';",
      'existsSync(path.join(ROOT, FEATURES, stories[0]));',
    ].join('\n'),
    'scripts/a/data.mjs':
      "export const stories = ['views/V.states.stories.tsx'];",
    'scripts/a/walker.test.mjs':
      "readdirSync(join(ROOT, 'apps', 'web', 'styles'));",
    'scripts/a/broad.test.mjs': "existsSync(join(ROOT, 'apps/web'));",
    'scripts/a/unrelated.test.mjs': "existsSync(join(ROOT, 'docs/notes'));",
    'apps/web/components/features/views/Existing.tsx': 'export {};',
    'apps/web/styles/tokens.css': ':root {}',
    'docs/notes/a.md': '# a',
  });
  try {
    const tests = [
      'scripts/a/registration.test.mjs',
      'scripts/a/walker.test.mjs',
      'scripts/a/broad.test.mjs',
      'scripts/a/unrelated.test.mjs',
    ];
    // The story file does not exist on the base: only the directory names it.
    assert.deepEqual(
      testsAffectedBy(
        tests,
        ['apps/web/components/features/views/V.states.stories.tsx'],
        root
      ),
      ['scripts/a/registration.test.mjs']
    );
    assert.deepEqual(
      testsAffectedBy(tests, ['apps/web/styles/new.css'], root),
      ['scripts/a/walker.test.mjs']
    );
    // Two-segment directories are too broad to select on.
    assert.deepEqual(testsAffectedBy(tests, ['apps/web/README.md'], root), []);
    assert.deepEqual(testsAffectedBy(tests, ['docs/notes/b.md'], root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the story registration contract follows the feature story directory', () => {
  const root = join(import.meta.dirname, '../../..');
  const contract =
    'scripts/lib/__tests__/pr-visual-story-capture-registration.test.mjs';
  assert.deepEqual(
    testsAffectedBy(
      [contract],
      ['apps/web/components/features/views/NewSurface.states.stories.tsx'],
      root
    ),
    [contract]
  );
});
