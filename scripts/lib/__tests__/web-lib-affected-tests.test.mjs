import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  NODE_ENVIRONMENT_LIST,
  NODE_ENVIRONMENT_LIST_TESTS,
  nodeEnvironmentListTests,
  selectWebLibTests,
  unplacedTests,
} from '../web-lib-affected-tests.mjs';
import { pathKeys, selectSourceReadTests } from '../web-source-read-tests.mjs';

const ROOT = join(import.meta.dirname, '../../..');
const STRIPE_SKIP_TEST =
  'apps/web/tests/unit/security/stripe-skip-reasons.test.ts';

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'web-lib-affected-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  );
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { cwd: root, env, encoding: 'utf8' }
    );
  const write = entries => {
    for (const [path, body] of Object.entries(entries)) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), body);
    }
  };
  const commit = () => {
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
  };
  git('init', '-q', '-b', 'main');
  write(files);
  commit();
  git('switch', '-q', '-c', 'feature');
  return { root, git, write, commit };
}

const select = (root, files, graph = () => []) =>
  selectWebLibTests({ root, base: 'main', files, graph });

test('process.cwd() paths are keys in the selector hosted PR checks share', () => {
  assert.ok(
    pathKeys("join(process.cwd(), 'lib', 'stripe', 'webhooks')").has(
      'lib/stripe/webhooks'
    )
  );
  // Jovie#29329 left the merge queue on this test.
  assert.ok(
    selectSourceReadTests([
      'apps/web/lib/stripe/webhooks/handlers/charge-handler.ts',
    ]).includes(STRIPE_SKIP_TEST)
  );
});

test('the scanner Jovie#29299 broke is always selected', () => {
  assert.ok(unplacedTests(ROOT).includes(NODE_ENVIRONMENT_LIST_TESTS[0]));
});

test('tests that nothing can place are found by rule', t => {
  const placed = {
    'apps/web/lib/plain.test.ts': "import { a } from './a';",
    'apps/web/lib/keyed.test.ts':
      "import { readFileSync } from 'node:fs';\nreadFileSync('apps/web/lib/a.ts');",
  };
  const unplaced = {
    'apps/web/tests/scan.test.ts':
      "import { readdirSync } from 'node:fs';\nreaddirSync('apps/web/lib');",
    'apps/web/tests/child.test.ts':
      "import { spawnSync } from 'node:child_process';",
    'apps/web/tests/computed.test.ts': 'await import(modulePath);',
    'apps/web/tests/nokey.test.ts':
      "import { readFileSync } from 'node:fs';\nreadFileSync(file);",
    'apps/web/tests/browser.test.ts':
      "import { readFileSync } from 'node:fs';\nchromium.launch();",
    'apps/web/tests/helper.test.ts': "import { read } from './outer';",
    'apps/web/tests/product-scan.test.ts':
      "import { audit } from '@jovie/copy/audit';",
  };
  const { root } = fixture(t, {
    ...placed,
    ...unplaced,
    'apps/web/lib/a.ts': 'export const a = 1;',
    'apps/web/tests/outer.ts': "export { read } from './inner';",
    'apps/web/tests/inner.ts': "import { readFileSync } from 'node:fs';",
    'packages/copy/audit.ts': "import { readdirSync } from 'node:fs';",
  });
  assert.deepEqual(unplacedTests(root), Object.keys(unplaced).sort());
});

test('a lib change selects graph, disk-read and unplaced tests', t => {
  const { root, write, commit } = fixture(t, {
    'apps/web/lib/a.ts': 'export const a = 1;',
    'apps/web/lib/graph.test.ts': "import { a } from './a';",
    'apps/web/lib/other.test.ts': "import { b } from './b';",
    'apps/web/tests/disk.test.ts':
      "import { readFileSync } from 'node:fs';\nreadFileSync(join(process.cwd(), 'lib', 'a.ts'));",
    'apps/web/tests/scan.test.ts':
      "import { readdirSync } from 'node:fs';\nreaddirSync(root);",
  });
  write({ 'apps/web/lib/a.ts': 'export const a = 2;' });
  commit();
  assert.deepEqual(
    select(root, ['apps/web/lib/a.ts'], () => ['apps/web/lib/graph.test.ts']),
    [
      'apps/web/lib/graph.test.ts',
      'apps/web/tests/disk.test.ts',
      'apps/web/tests/scan.test.ts',
    ]
  );
});

test('a selection that cannot be trusted throws, so the full suite runs', t => {
  const { root, git, commit } = fixture(t, {
    'apps/web/lib/a.ts': 'export const a = 1;',
    'apps/web/lib/b.ts': 'export const b = 1;',
    'apps/web/tests/scan.test.ts':
      "import { readdirSync } from 'node:fs';\nreaddirSync(root);",
  });
  // The always-run scan test alone is not a selection for the change.
  assert.throws(() => select(root, ['apps/web/lib/a.ts']), /no test was/);
  assert.throws(
    () =>
      select(root, ['apps/web/lib/a.ts'], () => {
        throw new Error('graph failed');
      }),
    /graph failed/
  );
  assert.throws(
    () => select(root, ['apps/web/lib/a.ts', 'apps/web/lib/data.json']),
    /lib data file/
  );
  git('mv', 'apps/web/lib/b.ts', 'apps/web/lib/c.ts');
  commit();
  assert.throws(
    () => select(root, ['apps/web/lib/c.ts'], () => ['x.test.ts']),
    /removed or renamed: apps\/web\/lib\/b\.ts/
  );
});

test('a node-environment list edit selects the edited tests and its checks', t => {
  const list = entries => `${JSON.stringify(entries, null, 2)}\n`;
  const { root, write, commit } = fixture(t, {
    [NODE_ENVIRONMENT_LIST]: list(['lib/old.test.ts', 'lib/kept.test.ts']),
    'apps/web/lib/old.test.ts': '',
    'apps/web/lib/new.test.ts': '',
    'apps/web/lib/kept.test.ts': '',
    [NODE_ENVIRONMENT_LIST_TESTS[0]]: '',
    [NODE_ENVIRONMENT_LIST_TESTS[1]]: '',
  });
  write({
    [NODE_ENVIRONMENT_LIST]: list(['lib/kept.test.ts', 'lib/new.test.ts']),
  });
  commit();
  assert.deepEqual(select(root, [NODE_ENVIRONMENT_LIST]), [
    'apps/web/lib/new.test.ts',
    'apps/web/lib/old.test.ts',
    ...NODE_ENVIRONMENT_LIST_TESTS,
  ]);
});

test('any other node-environment list edit throws', () => {
  const before = JSON.stringify(['lib/a.test.ts', 'lib/b.test.ts']);
  for (const after of [
    before,
    '{}',
    'not json',
    JSON.stringify(['lib/b.test.ts', 'lib/a.test.ts']),
    JSON.stringify(['lib/a.test.ts', 'lib/a.test.ts', 'lib/b.test.ts']),
    JSON.stringify(['lib/a.test.ts', 'lib/b.test.ts', 'lib/folder/']),
    JSON.stringify(['lib/a.test.ts', 'lib/b.test.ts', 1]),
  ])
    assert.throws(() => nodeEnvironmentListTests(before, after), after);
});
