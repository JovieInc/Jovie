import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

const POINTER =
  'version https://git-lfs.github.com/spec/v1\noid sha256:' +
  '0'.repeat(64) +
  '\nsize 117206\n';

// The base's served tree as checkout leaves it: an LFS file under public, a
// public link into the screenshot catalog (whose target is the LFS file), a
// plain image, and a large file that happens to share the pointer's first line.
function writePublicTree(root, listing) {
  const pub = join(root, 'apps/web/public');
  const catalog = join(root, 'apps/web/screenshot-catalog/current');
  for (const path of [
    join(pub, 'device-bezels'),
    join(pub, 'product-screenshots'),
    catalog,
  ])
    mkdirSync(path, { recursive: true });
  writeFileSync(join(pub, 'favicon.png'), 'PNG bytes');
  writeFileSync(join(pub, 'notes.txt'), POINTER + 'x'.repeat(2048));
  if (listing === 'empty') return;
  writeFileSync(join(pub, 'device-bezels/frame.png'), POINTER);
  writeFileSync(join(catalog, 'menu-mobile.png'), POINTER);
  symlinkSync(
    '../../screenshot-catalog/current/menu-mobile.png',
    join(pub, 'product-screenshots/menu-mobile.png')
  );
  if (listing === 'failed')
    symlinkSync('..', join(pub, 'product-screenshots/loop'));
}

function runBaseline(t, listing) {
  const root = mkdtempSync(join(tmpdir(), 'jovie-lighthouse-lfs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const runner = join(root, 'runner');
  const source = join(root, 'source');
  for (const path of [bin, runner, source]) mkdirSync(path);
  for (const file of [
    new URL('./lighthouse-build-baseline.sh', import.meta.url),
    new URL('./lighthouse-install-scope.mjs', import.meta.url),
  ])
    copyFileSync(file, join(source, basename(file.pathname)));
  writePublicTree(root, listing);
  const calls = join(root, 'calls.jsonl');
  const output = join(root, 'output');
  writeFileSync(output, '');
  writeFileSync(
    join(bin, 'git'),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const record = value => fs.appendFileSync(process.env.BASELINE_CALLS, JSON.stringify(value) + '\\n');
record(args);
if (args[0] === 'rev-parse') process.stdout.write('a'.repeat(40));
else if (['status', 'fetch', 'diff', 'ls-files', 'checkout'].includes(args[0])) {}
else if (args[0] === 'show') process.stdout.write('importers:\\n  .:\\n');
else if (args[0] === 'lfs' && args[1] === 'install') {}
else if (args[0] === 'lfs' && args[1] === 'pull') {
  const mode = process.env.BASELINE_LISTING;
  if (mode === 'pull-failed') process.exit(8);
  const include = args[args.indexOf('--include') + 1];
  record({ include: include.split(',') });
  // Hydrates exactly the paths named, as git lfs pull does for plain paths.
  if (mode !== 'partial')
    for (const path of include.split(',')) fs.writeFileSync(path, 'PNG bytes');
} else throw new Error('Unexpected git call: ' + JSON.stringify(args));
`,
    { mode: 0o755 }
  );
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(process.env.BASELINE_CALLS, JSON.stringify('build') + '\\n');
const pointer = 'version https://git-lfs.github.com/spec/v1\\n';
const walk = dir => fs.readdirSync(dir).flatMap(name => {
  const path = dir + '/' + name;
  return fs.statSync(path).isDirectory() ? walk(path) : [path];
});
// The base build's postbuild guard: refuse any served pointer.
if (walk('apps/web/public').some(path => fs.statSync(path).size <= 1024 && fs.readFileSync(path, 'utf8').startsWith(pointer))) process.exit(9);
fs.mkdirSync('apps/web/.next/standalone/apps/web', { recursive: true });
fs.writeFileSync('apps/web/.next/standalone/apps/web/server.js', '// fixture');
`,
    { mode: 0o755 }
  );
  const result = spawnSync(
    'bash',
    [join(source, 'lighthouse-build-baseline.sh'), 'build'],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        RUNNER_TEMP: runner,
        BASE_SHA: 'b'.repeat(40),
        BASELINE_DIR: join(root, 'baseline'),
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(root, 'summary'),
        BASELINE_CALLS: calls,
        BASELINE_LISTING: listing,
      },
      encoding: 'utf8',
    }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return {
    output: readFileSync(output, 'utf8'),
    calls: readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line)),
  };
}

const pulls = calls =>
  calls.filter(call => call && Array.isArray(call.include));

test('pulls every served pointer, through public symlinks, before building', t => {
  const result = runBaseline(t, 'served');
  assert.deepEqual(pulls(result.calls), [
    {
      include: [
        'apps/web/public/device-bezels/frame.png',
        'apps/web/screenshot-catalog/current/menu-mobile.png',
      ],
    },
  ]);
  const pull = result.calls.findIndex(call => call?.include);
  assert.ok(result.calls.indexOf('build') > pull);
  assert.match(result.output, /^built=true$/m);
  assert.doesNotMatch(result.output, /^lost=/m);
});

test('reports an unlistable public tree as a lost baseline without compiling', t => {
  const result = runBaseline(t, 'failed');
  assert.match(result.output, /^built=false$/m);
  assert.match(
    result.output,
    /^lost=could not list the base's Git LFS pointers$/m
  );
  assert.ok(!result.calls.includes('build'));
  assert.deepEqual(pulls(result.calls), []);
});

test('builds a base without LFS assets without attempting an unnecessary pull', t => {
  const result = runBaseline(t, 'empty');
  assert.match(result.output, /^built=true$/m);
  assert.ok(result.calls.includes('build'));
  assert.ok(
    !result.calls.some(call => Array.isArray(call) && call[1] === 'pull')
  );
});

test('retains a failed pull as a lost baseline without compiling unhydrated assets', t => {
  const result = runBaseline(t, 'pull-failed');
  assert.match(result.output, /^built=false$/m);
  assert.match(
    result.output,
    /^lost=could not pull the base's Git LFS files$/m
  );
  assert.ok(!result.calls.includes('build'));
});

test('names the pointers a pull left behind instead of compiling them', t => {
  const result = runBaseline(t, 'partial');
  assert.match(result.output, /^built=false$/m);
  assert.match(
    result.output,
    /^lost=2 served file\(s\) were still Git LFS pointers after the pull, first apps\/web\/public\/device-bezels\/frame\.png$/m
  );
  assert.ok(!result.calls.includes('build'));
});
