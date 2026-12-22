import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  uiTestClasses as selectionClasses,
  shardTwo,
} from './full-regression-shard-selection.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const iosDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(iosDir, '../..');
const shardOne = readFileSync(
  path.join(scriptDir, 'full-regression-shard-1.txt'),
  'utf8'
)
  .split('\n')
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('#'));
const workflow = readFileSync(
  path.join(repoRoot, '.github/workflows/ios-ci.yml'),
  'utf8'
);
const scheme = readFileSync(
  path.join(iosDir, 'Jovie.xcodeproj/xcshareddata/xcschemes/Jovie.xcscheme'),
  'utf8'
);

function uiTestClasses() {
  const dir = path.join(iosDir, 'JovieUITests');
  const classes = new Map();
  for (const file of readdirSync(dir).filter(name => name.endsWith('.swift'))) {
    const source = readFileSync(path.join(dir, file), 'utf8');
    for (const match of source.matchAll(/class (\w+): XCTestCase \{/g)) {
      const methods = new Set(
        [...source.matchAll(/^\s*func (test\w+)\(\)/gm)].map(m => m[1])
      );
      classes.set(match[1], methods);
    }
  }
  return classes;
}

test('every shard 1 identifier names a real target, class or test', () => {
  const classes = uiTestClasses();
  assert.equal(new Set(shardOne).size, shardOne.length, 'no duplicates');
  for (const id of shardOne) {
    const [target, className, method] = id.split('/');
    if (target === 'JovieTests') {
      assert.equal(id, 'JovieTests', `${id}: run the unit target whole`);
      continue;
    }
    assert.equal(target, 'JovieUITests', `${id}: unknown target`);
    assert.ok(classes.has(className), `${id}: no XCTestCase ${className}`);
    if (method) {
      assert.ok(classes.get(className).has(method), `${id}: no ${method}`);
    }
  }
});

test('shards 1 and 2 run every test exactly once, both by -only-testing', () => {
  const classes = uiTestClasses();
  const runs = new Map();
  const count = id => runs.set(id, (runs.get(id) ?? 0) + 1);
  for (const id of [...shardOne, ...shardTwo(shardOne, selectionClasses())]) {
    const [target, className, method] = id.split('/');
    if (target === 'JovieTests') {
      count('JovieTests');
    } else if (method) {
      count(`${className}/${method}`);
    } else {
      for (const name of classes.get(className)) count(`${className}/${name}`);
    }
  }
  const expected = ['JovieTests'];
  for (const [className, methods] of classes) {
    for (const name of methods) expected.push(`${className}/${name}`);
  }
  assert.deepEqual([...runs.keys()].sort(), expected.sort(), 'nothing dropped');
  for (const [id, times] of runs)
    assert.equal(times, 1, `${id} runs ${times}x`);

  assert.match(
    workflow,
    /shard: \$\{\{ fromJSON\(inputs\.full-regression && '\[1, 2\]' \|\| '\[0\]'\) \}\}/
  );
  assert.match(
    workflow,
    /full-regression-shard-selection\.mjs "\$JOVIE_IOS_FULL_REGRESSION_SHARD"/
  );
  assert.match(workflow, /selection_args\+=\("-only-testing:\$identifier"\)/);
  assert.doesNotMatch(workflow, /-skip-testing/);
  assert.match(workflow, /fail-fast: false/);
  // The scheme tests exactly these two bundles, so the shards cover the suite.
  const bundles = [...scheme.matchAll(/BlueprintName = "(\w+Tests)"/g)].map(
    m => m[1]
  );
  assert.deepEqual([...new Set(bundles)].sort(), [
    'JovieTests',
    'JovieUITests',
  ]);
  assert.doesNotMatch(scheme, /skipped = "YES"/);
});

test('the selection script prints each shard and rejects any other', () => {
  const run = shard =>
    spawnSync(
      process.execPath,
      [path.join(scriptDir, 'full-regression-shard-selection.mjs'), shard],
      {
        encoding: 'utf8',
      }
    );
  assert.deepEqual(run('1').stdout.trim().split('\n'), shardOne);
  assert.deepEqual(run('2').stdout.trim().split('\n'), shardTwo());
  assert.notEqual(run('3').status, 0);
});
