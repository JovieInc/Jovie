#!/usr/bin/env node
// Prints one xcodebuild -only-testing identifier per line for a full-regression
// shard (JOV-17735). Shard 1 is full-regression-shard-1.txt. Shard 2 is every
// other UI test, read from the JovieUITests sources, so a new or renamed test
// still lands in shard 2. Both shards use -only-testing: with -skip-testing the
// shard 2 runner took 3x longer to bootstrap and the hosted runner's stall
// handler killed it before any test ran.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const iosDir = path.resolve(scriptDir, '..');

export function readShardOne(
  file = path.join(scriptDir, 'full-regression-shard-1.txt')
) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
}

/** Map of UI test class name to its test method names, in source order. */
export function uiTestClasses(dir = path.join(iosDir, 'JovieUITests')) {
  const classes = new Map();
  for (const file of readdirSync(dir)
    .filter(name => name.endsWith('.swift'))
    .sort()) {
    const source = readFileSync(path.join(dir, file), 'utf8');
    const declared = [...source.matchAll(/class (\w+): XCTestCase \{/g)];
    if (declared.length !== 1) {
      throw new Error(
        `${file}: expected one XCTestCase class, found ${declared.length}`
      );
    }
    const methods = [...source.matchAll(/^\s*func (test\w+)\(\)/gm)].map(
      m => m[1]
    );
    classes.set(declared[0][1], methods);
  }
  return classes;
}

export function shardTwo(shardOne = readShardOne(), classes = uiTestClasses()) {
  const listed = new Set(shardOne);
  const selection = [];
  for (const [className, methods] of classes) {
    const classId = `JovieUITests/${className}`;
    if (listed.has('JovieUITests') || listed.has(classId)) continue;
    const remaining = methods.filter(
      method => !listed.has(`${classId}/${method}`)
    );
    if (remaining.length === methods.length) selection.push(classId);
    else selection.push(...remaining.map(method => `${classId}/${method}`));
  }
  return selection;
}

export function shardSelection(shard) {
  if (shard === '1') return readShardOne();
  if (shard === '2') return shardTwo();
  throw new Error(`full-regression shard must be 1 or 2 (got ${shard})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const selection = shardSelection(process.argv[2]);
  if (selection.length === 0)
    throw new Error(`shard ${process.argv[2]} selects no tests`);
  process.stdout.write(`${selection.join('\n')}\n`);
}
