import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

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
else if (args[0] === 'lfs' && args[1] === 'ls-files') {
  const mode = process.env.BASELINE_LISTING;
  const include = args[args.indexOf('--include') + 1] ?? '';
  if (mode === 'catalog-only') {
    // The served product shots are public symlinks into the LFS catalog.
    if (include.split(',').includes('apps/web/screenshot-catalog/current/*.png'))
      process.stdout.write('1234567890 - apps/web/screenshot-catalog/current/shot.png\\n');
    record('listing-complete');
    process.exit(0);
  }
  if (mode === 'failed') {
    process.stdout.write('1234567890 - apps/web/public/survey.png\\n');
    process.exit(7);
  }
  if (mode !== 'empty') {
    // A finite listing larger than a pipe buffer exposes an early-exit reader.
    const bytes = Buffer.from('1234567890 - apps/web/public/survey.png\\n'.repeat(8192));
    try {
      let written = 0;
      while (written < bytes.length) written += fs.writeSync(1, bytes, written);
    } catch (error) {
      if (error.code !== 'EPIPE') throw error;
      record('listing-sigpipe');
      process.exit(141);
    }
  }
  record('listing-complete');
} else if (args[0] === 'lfs' && args[1] === 'install') {}
else if (args[0] === 'lfs' && args[1] === 'pull') {
  if (process.env.BASELINE_LISTING === 'pull-failed') process.exit(8);
  if (
    process.env.BASELINE_LISTING === 'catalog-only' &&
    !args[args.indexOf('--include') + 1].split(',').includes('apps/web/screenshot-catalog/current/*.png')
  ) process.exit(10);
  fs.writeFileSync(process.env.BASELINE_HYDRATED, 'hydrated');
} else throw new Error('Unexpected git call: ' + JSON.stringify(args));
`,
    { mode: 0o755 }
  );
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(process.env.BASELINE_CALLS, JSON.stringify('build') + '\\n');
if (process.env.BASELINE_LISTING !== 'empty' && !fs.existsSync(process.env.BASELINE_HYDRATED)) process.exit(9);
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
        BASELINE_HYDRATED: join(root, 'hydrated'),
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

test('hydrates a complete LFS listing before building without an early-reader SIGPIPE', t => {
  const result = runBaseline(t, 'large');
  const pull = result.calls.findIndex(
    call => Array.isArray(call) && call[0] === 'lfs' && call[1] === 'pull'
  );
  assert.ok(result.calls.includes('listing-complete'));
  assert.ok(pull > result.calls.indexOf('listing-complete'));
  assert.ok(result.calls.indexOf('build') > pull);
  assert.ok(!result.calls.includes('listing-sigpipe'));
  assert.match(result.output, /^built=true$/m);
  assert.doesNotMatch(result.output, /^lost=/m);
});

test('reports a failed LFS listing as a lost baseline without compiling partial assets', t => {
  const result = runBaseline(t, 'failed');
  assert.match(result.output, /^built=false$/m);
  assert.match(
    result.output,
    /^lost=could not list the base's Git LFS files$/m
  );
  assert.ok(!result.calls.includes('build'));
  assert.ok(
    !result.calls.some(
      call => Array.isArray(call) && call[0] === 'lfs' && call[1] === 'pull'
    )
  );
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

test('hydrates the screenshot catalog the public product shots link to', t => {
  const result = runBaseline(t, 'catalog-only');
  const pull = result.calls.find(
    call => Array.isArray(call) && call[0] === 'lfs' && call[1] === 'pull'
  );
  assert.ok(pull, 'catalog-only base must still pull LFS art');
  assert.deepEqual(pull[pull.indexOf('--include') + 1].split(','), [
    'apps/web/screenshot-catalog/current/*.png',
    'apps/web/public/**',
  ]);
  assert.ok(result.calls.indexOf('build') > result.calls.indexOf(pull));
  assert.match(result.output, /^built=true$/m);
});
