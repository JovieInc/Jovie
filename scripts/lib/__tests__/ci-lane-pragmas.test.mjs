// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SCRIPT_CONTRACT_NODE_TESTS,
  SCRIPT_CONTRACT_VITEST_TESTS,
} from '../../ci-fast-lanes.mjs';
import {
  CI_LANE_IDS,
  ciLaneRepoRoot,
  discoverCiLaneTests,
  listCiLaneCandidates,
  parseCiLaneDeclaration,
  requireCiLaneTests,
  SCRIPT_CONTRACT_NODE_LANE,
  SCRIPT_CONTRACT_VITEST_LANE,
  withCiLaneDeclaration,
} from '../ci-lane-pragmas.mjs';
import {
  inventoryScriptTests,
  KNOWN_RED_ORPHANS,
} from '../ci-script-test-inventory.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
// Built by concatenation so no fixture line here starts with a declaration.
const NODE = '// ci-lane: ' + SCRIPT_CONTRACT_NODE_LANE;
const VITEST = '// ci-lane: ' + SCRIPT_CONTRACT_VITEST_LANE;

/** @param {Record<string, string>} files */
function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'ci-lane-pragmas-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

test('parses a declaration in the leading comment block only', () => {
  assert.equal(parseCiLaneDeclaration("import 'x';\n"), null);
  assert.deepEqual(parseCiLaneDeclaration(NODE + '\nimport x;\n'), {
    lane: SCRIPT_CONTRACT_NODE_LANE,
    group: null,
  });
  assert.deepEqual(
    parseCiLaneDeclaration(
      '#!/usr/bin/env node\n// biome-ignore lint: x\n' + VITEST + ' group=a-b\n'
    ),
    { lane: SCRIPT_CONTRACT_VITEST_LANE, group: 'a-b' }
  );
  // Indented or quoted mentions are not declarations.
  assert.equal(parseCiLaneDeclaration("const a = '" + NODE + "';\n"), null);
});

test('a malformed, misplaced, repeated or unknown declaration throws', () => {
  /** @type {Array<[string, RegExp]>} */
  const cases = [
    ['// ci-lane:script-contract-node\n', /malformed/u],
    ['// CI-Lane: script-contract-node\n', /malformed/u],
    [NODE + ' group=Bad_Key\n', /malformed/u],
    ["import x from 'y';\n" + NODE + '\n', /leading comment block/u],
    [NODE + '\n' + VITEST + '\n', /second ci-lane/u],
    ['// ci-lane: ' + 'script-contract-nodes\n', /unknown ci-lane/u],
  ];
  for (const [text, error] of cases)
    assert.throws(() => parseCiLaneDeclaration(text, 'a.test.mjs'), error);
});

test('withCiLaneDeclaration writes what the parser reads', () => {
  const text = withCiLaneDeclaration(
    '#!/usr/bin/env node\nimport x;\n',
    SCRIPT_CONTRACT_NODE_LANE,
    'pair'
  );
  assert.equal(text.split('\n')[1], NODE + ' group=pair');
  assert.deepEqual(parseCiLaneDeclaration(text), {
    lane: SCRIPT_CONTRACT_NODE_LANE,
    group: 'pair',
  });
  assert.throws(() => withCiLaneDeclaration('', 'nope'), /unknown/u);
});

test('groups form one sorted, space-joined entry; entries sort by first path', () => {
  const files = {
    'scripts/z.test.mjs': NODE + ' group=pair\n',
    'scripts/b.test.mjs': NODE + '\n',
    'scripts/a.test.mjs': NODE + ' group=pair\n',
    'scripts/v.test.ts': VITEST + '\n',
    'scripts/none.test.mjs': "import 'x';\n",
  };
  const lanes = discoverCiLaneTests('/unused', {
    files: Object.keys(files),
    read: file => files[file],
  });
  assert.deepEqual(lanes[SCRIPT_CONTRACT_NODE_LANE], [
    'scripts/a.test.mjs scripts/z.test.mjs',
    'scripts/b.test.mjs',
  ]);
  assert.deepEqual(lanes[SCRIPT_CONTRACT_VITEST_LANE], ['scripts/v.test.ts']);
  assert.ok(Object.isFrozen(lanes[SCRIPT_CONTRACT_NODE_LANE]));
});

test('a Vitest file outside scripts/ or a group split across lanes throws', () => {
  const run = files =>
    discoverCiLaneTests('/unused', {
      files: Object.keys(files),
      read: file => files[file],
    });
  assert.throws(
    () => run({ '.github/scripts/a.test.mjs': VITEST + '\n' }),
    /--root scripts/u
  );
  assert.throws(
    () =>
      run({
        'scripts/a.test.mjs': NODE + ' group=g\n',
        'scripts/b.test.mjs': VITEST + ' group=g\n',
      }),
    /group=g is already used/u
  );
});

test('the directory walk finds declarations outside git and skips fixtures', t => {
  const root = fixture(t, {
    'scripts/a.test.mjs': NODE + '\n',
    'scripts/fixtures/b.test.mjs': NODE + '\n',
    'scripts/node_modules/c.test.mjs': NODE + '\n',
    '.claude/hooks/d.test.mjs': NODE + '\n',
    'apps/e.test.mjs': NODE + '\n',
    'scripts/f.mjs': NODE + '\n',
  });
  assert.equal(ciLaneRepoRoot(root), root);
  assert.deepEqual(listCiLaneCandidates(root), [
    '.claude/hooks/d.test.mjs',
    'scripts/a.test.mjs',
  ]);
});

test('an empty catalog fails loudly instead of running zero tests', () => {
  const empty = Object.fromEntries(CI_LANE_IDS.map(id => [id, []]));
  assert.throws(() => requireCiLaneTests(empty, '/x'), /found no tests/u);
});

test('an undeclared test file is reported unrun by the inventory', async t => {
  const root = fixture(t, {
    'package.json': '{"scripts":{}}\n',
    'scripts/ci-fast-lanes.mjs': 'export const x = 1;\n',
    'scripts/declared.test.mjs': NODE + '\n',
    'scripts/undeclared.test.mjs': "import 'node:test';\n",
  });
  const { unrun } = await inventoryScriptTests(root);
  assert.deepEqual(unrun, ['scripts/undeclared.test.mjs']);
});

test('the real catalogs come from declarations and leave no new orphan', async () => {
  const lanes = discoverCiLaneTests(ciLaneRepoRoot(ROOT));
  requireCiLaneTests(lanes, ROOT);
  assert.deepEqual(
    SCRIPT_CONTRACT_NODE_TESTS,
    lanes[SCRIPT_CONTRACT_NODE_LANE]
  );
  assert.deepEqual(
    SCRIPT_CONTRACT_VITEST_TESTS,
    lanes[SCRIPT_CONTRACT_VITEST_LANE]
  );
  assert.ok(
    SCRIPT_CONTRACT_NODE_TESTS.includes(
      'scripts/lib/__tests__/ci-lane-pragmas.test.mjs'
    )
  );
  const { unrun } = await inventoryScriptTests(ROOT);
  const known = new Set(Object.keys(KNOWN_RED_ORPHANS));
  assert.deepEqual(
    unrun.filter(file => !known.has(file)),
    [],
    'declare "// ci-lane: <lane>" on the first line of each new test'
  );
});
