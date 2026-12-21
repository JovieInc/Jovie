import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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

test('shard 2 skips exactly the shard 1 list, so nothing is dropped', () => {
  assert.match(
    workflow,
    /shard: \$\{\{ fromJSON\(inputs\.full-regression && '\[1, 2\]' \|\| '\[0\]'\) \}\}/
  );
  assert.match(workflow, /selection_flag=-only-testing/);
  assert.match(
    workflow,
    /if \[\[ "\$JOVIE_IOS_FULL_REGRESSION_SHARD" == "2" \]\]; then\n\s+selection_flag=-skip-testing/
  );
  assert.match(workflow, /full-regression-shard-1\.txt/);
  assert.match(workflow, /fail-fast: false/);
  // The scheme still tests both bundles, so shard 2's complement is the rest.
  assert.match(scheme, /BlueprintName = "JovieTests"/);
  assert.match(scheme, /BlueprintName = "JovieUITests"/);
  assert.doesNotMatch(scheme, /skipped = "YES"/);
});
