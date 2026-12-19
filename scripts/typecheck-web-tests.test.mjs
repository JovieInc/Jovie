import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { WEB_TEST_TYPECHECK_OOM } from './lib/ci-fast-annotations.mjs';
import { NATIVE_TSC_VERSION, nativeTscPackageName } from './lib/native-tsc.mjs';
import {
  parseWebTestTypecheckMetrics,
  WEB_TEST_BUILDINFO,
  WEB_TEST_DIAGNOSTICS_PREFIX,
  withWebTestTypecheckDiagnostics,
} from './lib/web-test-typecheck-diagnostics.mjs';
import { parseTscOutput } from './typecheck-scripts.mjs';
import { DEFAULT_TSCONFIG_PATH } from './typecheck-web-tests.mjs';

const ROOT = resolve(dirname(DEFAULT_TSCONFIG_PATH), '../..');
const ERROR =
  "apps/web/tests/fixture.test.ts(1,1): error TS2322: Type 'string' is not assignable to type 'number'.\n";
const METRICS = [
  'Files: 42',
  'Types: 123',
  'Instantiations: 456',
  'Memory used: 321K',
  'I/O Read time: 0.02s',
  'I/O Write time: 0.01s',
  'Parse time: 1.25s',
  'ResolveModule time: 0.03s',
  'Program time: 1.30s',
  'Bind time: 0.40s',
  'Check time: 3.50s',
  'Emit time: 0.05s',
  'Total time: 5.25s',
  'PRIVATE_NOTE=do-not-forward',
].join('\n');

/** @param {import('node:test').TestContext} t */
function fixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), 'web-test-diagnostics-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of [
    'scripts/typecheck-web-tests.mjs',
    'scripts/typecheck-scripts.mjs',
    'scripts/lib/ci-fast-annotations.mjs',
    'scripts/lib/native-tsc.mjs',
    'scripts/lib/optional-destructured-dependency-repair.mjs',
    'scripts/lib/web-test-selectors.mjs',
    'scripts/lib/web-test-typecheck-diagnostics.mjs',
    'scripts/lib/web-test-typecheck-shards.mjs',
    'apps/web/tsconfig.test.json',
  ]) {
    const target = resolve(root, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(resolve(ROOT, file), target);
  }
  const nativePackage = resolve(root, 'node_modules', nativeTscPackageName());
  writeFileSync(resolve(root, 'package.json'), '{}');
  mkdirSync(resolve(nativePackage, 'lib'), { recursive: true });
  writeFileSync(
    resolve(nativePackage, 'package.json'),
    JSON.stringify({
      name: nativeTscPackageName(),
      version: NATIVE_TSC_VERSION,
    })
  );
  const compiler = resolve(nativePackage, 'lib/tsc');
  writeFileSync(
    compiler,
    `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
fs.appendFileSync('compiler-calls.jsonl', JSON.stringify(args) + '\\n');
if (args.includes('--showConfig')) {
  process.stdout.write(JSON.stringify({
    compilerOptions: { tsBuildInfoFile: './.cache/tsbuildinfo-tests', types: ['./tests/types/vitest', 'node'] },
    files: ['./tests/b.test.ts', './tests/types/vitest.d.ts', './tests/a.test.ts', './lib/c.test.ts'],
  }));
  process.exit(0);
}
fs.writeFileSync('compiler-args.json', JSON.stringify({ args, nodeOptions: process.env.NODE_OPTIONS }));
const status = Number(process.env.FIXTURE_TSC_STATUS);
const file = path.resolve(${JSON.stringify(WEB_TEST_BUILDINFO)});
if (status !== 137) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'written-state');
}
process.stdout.write(process.env.FIXTURE_TSC_OUTPUT);
if (args.includes('--extendedDiagnostics') && status !== 137) {
  process.stdout.write(${JSON.stringify(`${METRICS}\n`)});
}
if (process.env.FIXTURE_TSC_ABORT === '1') {
  fs.writeSync(2, 'FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory\\n');
  process.kill(process.pid, 'SIGABRT');
}
process.exit(status);
`
  );
  chmodSync(compiler, 0o755);
  const baseline = resolve(root, 'apps/web/typecheck-tests-baseline.json');
  const cache = resolve(root, WEB_TEST_BUILDINFO);
  return {
    root,
    cache,
    /** @param {{ output?: string, status?: number, count?: number, enabled?: string, cacheBefore?: string | null, override?: boolean, abort?: boolean, shards?: number }} [options] */
    run(options = {}) {
      const baselineText = JSON.stringify({
        schemaVersion: 1,
        totalErrors: options.count ?? 1,
        files:
          options.count === 0
            ? {}
            : {
                'apps/web/tests/fixture.test.ts': {
                  TS2322: options.count ?? 1,
                },
              },
      });
      writeFileSync(baseline, baselineText);
      rmSync(cache, { force: true });
      rmSync(resolve(root, 'compiler-calls.jsonl'), { force: true });
      if (options.cacheBefore !== null) {
        mkdirSync(dirname(cache), { recursive: true });
        writeFileSync(cache, options.cacheBefore ?? 'restored-state');
      }
      /** @type {NodeJS.ProcessEnv} */
      const env = {
        ...process.env,
        NODE_OPTIONS: '--max-old-space-size=256',
        FIXTURE_TSC_STATUS: String(options.status ?? 2),
        FIXTURE_TSC_OUTPUT: options.output ?? ERROR,
        FIXTURE_TSC_ABORT: options.abort ? '1' : '0',
      };
      for (const key of Object.keys(env)) {
        if (key.startsWith('GIT_') || key.startsWith('WEB_TEST_TYPECHECK_'))
          delete env[key];
      }
      env.WEB_TEST_TYPECHECK_SHARDS = String(options.shards ?? 1);
      if (options.enabled !== undefined)
        env.WEB_TEST_TYPECHECK_DIAGNOSTICS = options.enabled;
      if (options.override) {
        const config = resolve(root, 'custom-tsconfig.json');
        writeFileSync(config, '{}');
        env.WEB_TEST_TYPECHECK_TSCONFIG_PATH = config;
      }
      const result = spawnSync(
        process.execPath,
        ['scripts/typecheck-web-tests.mjs'],
        {
          cwd: root,
          env,
          encoding: 'utf8',
        }
      );
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      assert.equal(readFileSync(baseline, 'utf8'), baselineText);
      return {
        ...result,
        compiler: JSON.parse(
          readFileSync(resolve(root, 'compiler-args.json'), 'utf8')
        ),
        calls: readFileSync(resolve(root, 'compiler-calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map(line => JSON.parse(line)),
        receipts: result.stdout
          .split('\n')
          .filter(line => line.startsWith(WEB_TEST_DIAGNOSTICS_PREFIX))
          .map(line =>
            JSON.parse(line.slice(WEB_TEST_DIAGNOSTICS_PREFIX.length))
          ),
      };
    },
  };
}

for (const scenario of [
  { name: 'clean success', output: '', status: 0, count: 0, exit: 0 },
  {
    name: 'accepted existing diagnostics',
    output: ERROR,
    status: 2,
    count: 1,
    exit: 0,
  },
  {
    name: 'new error failure',
    output: ERROR + ERROR,
    status: 2,
    count: 1,
    exit: 1,
  },
  {
    name: 'compiler failure',
    output: 'compiler stopped\n',
    status: 137,
    count: 1,
    exit: 1,
  },
  {
    name: 'configuration failure',
    output: 'error TS2688: Missing fixture types.\n',
    status: 2,
    count: 1,
    exit: 1,
  },
]) {
  test(`diagnostics preserves the real wrapper's ${scenario.name}`, t => {
    const repo = fixture(t);
    const off = repo.run(scenario);
    const on = repo.run({ ...scenario, enabled: '1' });
    assert.equal(off.status, scenario.exit);
    assert.equal(on.status, off.status);
    assert.equal(on.stderr, off.stderr);
    assert.equal(
      on.stdout
        .split('\n')
        .filter(line => !line.startsWith(WEB_TEST_DIAGNOSTICS_PREFIX))
        .join('\n'),
      off.stdout
    );
    assert.deepEqual(off.compiler.args, [
      '-p',
      resolve(repo.root, 'apps/web/tsconfig.test.json'),
      '--pretty',
      'false',
      '--noEmit',
      '--incremental',
    ]);
    assert.deepEqual(on.compiler.args, [
      ...off.compiler.args,
      '--extendedDiagnostics',
    ]);
    assert.equal(on.compiler.nodeOptions, off.compiler.nodeOptions);
    assert.match(on.compiler.nodeOptions, /--max-old-space-size=8192/);
    assert.deepEqual(off.receipts, []);
    assert.equal(on.receipts.length, 2);
    assert.deepEqual(on.receipts[0], {
      phase: 'before',
      buildInfo: {
        path: WEB_TEST_BUILDINFO,
        state: 'present',
        bytes: Buffer.byteLength('restored-state'),
      },
    });
    assert.equal(on.receipts[1].phase, 'after');
    assert.equal(
      on.receipts[1].buildInfo.bytes,
      Buffer.byteLength(
        scenario.status === 137 ? 'restored-state' : 'written-state'
      )
    );
    assert.equal(
      on.receipts[1].metrics.checkMs,
      scenario.status === 137 ? undefined : 3500
    );
    assert.ok(JSON.stringify(on.receipts).length < 2000);
    assert.ok(!JSON.stringify(on.receipts).includes('PRIVATE_NOTE'));
  });
}

test('reports actual default cache absence and leaves custom-project state unobserved', t => {
  const repo = fixture(t);
  const missing = repo.run({ enabled: '1', cacheBefore: null });
  assert.deepEqual(missing.receipts[0].buildInfo, {
    path: WEB_TEST_BUILDINFO,
    state: 'missing',
    bytes: null,
  });
  assert.deepEqual(missing.receipts[1].buildInfo, {
    path: WEB_TEST_BUILDINFO,
    state: 'present',
    bytes: 13,
  });
  const custom = repo.run({ enabled: '1', override: true });
  assert.equal(custom.status, 0);
  assert.deepEqual(
    custom.receipts.map(receipt => receipt.buildInfo),
    [
      { path: null, state: 'unobserved', bytes: null },
      { path: null, state: 'unobserved', bytes: null },
    ]
  );
});

test('only the explicit value 1 enables diagnostics', t => {
  const repo = fixture(t);
  for (const enabled of ['', '0', 'true']) {
    const result = repo.run({ enabled });
    assert.equal(result.status, 0);
    assert.deepEqual(result.receipts, []);
    assert.ok(!result.compiler.args.includes('--extendedDiagnostics'));
  }
});

test('numeric metrics never become baseline errors or arbitrary output fields', () => {
  const metrics = parseWebTestTypecheckMetrics(
    [
      METRICS,
      'constructor: 9',
      '__proto__: 9',
      'Parse time: Infinitys',
      'Bind time: -1s',
      'Check time: 9s do-not-forward',
      `Total time: ${'9'.repeat(400)}s`,
    ].join('\n')
  );
  assert.deepEqual(metrics, {
    files: 42,
    types: 123,
    instantiations: 456,
    memoryK: 321,
    ioReadMs: 20,
    ioWriteMs: 10,
    parseMs: 1250,
    resolveModuleMs: 30,
    programMs: 1300,
    bindMs: 400,
    checkMs: 3500,
    emitMs: 50,
    totalMs: 5250,
  });
  assert.deepEqual(parseTscOutput(ERROR + METRICS), parseTscOutput(ERROR));
  assert.deepEqual(parseTscOutput(METRICS).counts, new Map());
});

test('observation failures never replace success, compiler failure or a thrown compiler error', () => {
  for (const status of [0, 137]) {
    const result = { status, output: 'compiler output' };
    const receipts = [];
    const run = withWebTestTypecheckDiagnostics(
      () => result,
      '/fixture/buildinfo',
      {
        stat: () => {
          throw Object.assign(new Error('private details'), { code: 'EACCES' });
        },
        write: line => receipts.push(line),
      }
    );
    assert.equal(run({ tsconfig: 'fixture.json' }), result);
    assert.ok(
      receipts.every(
        line => line.includes('unreadable') && !line.includes('private details')
      )
    );
    const brokenWriter = withWebTestTypecheckDiagnostics(() => result, null, {
      write: () => {
        throw new Error('output closed');
      },
    });
    assert.equal(brokenWriter({ tsconfig: 'fixture.json' }), result);
  }
  const error = new Error('compiler threw');
  const run = withWebTestTypecheckDiagnostics(() => {
    throw error;
  }, null);
  assert.throws(
    () => run({ tsconfig: 'fixture.json' }),
    thrown => thrown === error
  );
});

test('compiler heap exhaustion is an infrastructure failure even after diagnostics', t => {
  const result = fixture(t).run({ abort: true, enabled: '1' });
  assert.equal(result.status, 75);
  assert.match(result.stderr, /FATAL ERROR: .*JavaScript heap out of memory/);
  assert.ok(result.stderr.split('\n').includes(WEB_TEST_TYPECHECK_OOM));
});

test('compiler heap exhaustion on exit 1 without SIGABRT is infrastructure', t => {
  const oom =
    'FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory\n';
  const result = fixture(t).run({ status: 1, output: oom });
  assert.equal(result.status, 75);
  assert.ok(result.stderr.split('\n').includes(WEB_TEST_TYPECHECK_OOM));
});

test('default graph runs as serialized shards that share declarations and dedupe repeated diagnostics', t => {
  const repo = fixture(t);
  const result = repo.run({ shards: 2, enabled: '1' });
  assert.equal(result.status, 0, result.stderr);
  const web = resolve(repo.root, 'apps/web');
  const shardPaths = [1, 2].map(n =>
    resolve(web, `.cache/tsconfig.test.shard-${n}.json`)
  );
  assert.deepEqual(result.calls, [
    [
      '-p',
      resolve(web, 'tsconfig.test.json'),
      '--pretty',
      'false',
      '--showConfig',
    ],
    ...shardPaths.map(path => [
      '-p',
      path,
      '--pretty',
      'false',
      '--noEmit',
      '--incremental',
      '--extendedDiagnostics',
    ]),
  ]);
  const shards = shardPaths.map(path => JSON.parse(readFileSync(path, 'utf8')));
  assert.deepEqual(
    shards.map(shard => shard.files.map(file => file.slice(web.length + 1))),
    [
      ['tests/types/vitest.d.ts', 'lib/c.test.ts', 'tests/a.test.ts'],
      ['tests/types/vitest.d.ts', 'tests/b.test.ts'],
    ]
  );
  assert.deepEqual(
    shards.map(shard => shard.compilerOptions.tsBuildInfoFile),
    [
      resolve(web, '.cache/tsbuildinfo-tests'),
      resolve(web, '.cache/tsbuildinfo-tests-2'),
    ]
  );
  assert.ok(shards.every(shard => shard.extends === '../tsconfig.test.json'));
  for (const shard of shards) {
    assert.deepEqual(shard.compilerOptions.types, [
      resolve(web, 'tests/types/vitest'),
      'node',
    ]);
  }
  assert.match(result.stdout, /PASS — 1 pre-existing errors/);
  const after = result.receipts.find(receipt => receipt.phase === 'after');
  assert.equal(after.metrics.checkMs, 7000);
  assert.equal(after.metrics.memoryK, 321);
});

test('heap exhaustion in any shard is an infrastructure failure', t => {
  const result = fixture(t).run({ shards: 2, abort: true });
  assert.equal(result.status, 75);
  assert.equal(result.calls.length, 2);
  assert.ok(result.stderr.split('\n').includes(WEB_TEST_TYPECHECK_OOM));
});
