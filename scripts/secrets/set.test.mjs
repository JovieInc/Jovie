import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  commandFor,
  normalizeValue,
  parseArgs,
  parseTarget,
  report,
  scrub,
  setSecret,
  spawnWithStdin,
} from './set.mjs';

const VALUE = 'sk_live_not_a_real_value_123456';

test('parses every target kind', () => {
  assert.deepEqual(parseTarget('vercel:production'), {
    kind: 'vercel',
    project: undefined,
    environment: 'production',
    spec: 'vercel:production',
  });
  assert.equal(parseTarget('vercel:prj_123:preview').project, 'prj_123');
  assert.deepEqual(parseTarget('gh:JovieInc/Jovie@Production – jovie'), {
    kind: 'gh',
    repo: 'JovieInc/Jovie',
    environment: 'Production – jovie',
    spec: 'gh:JovieInc/Jovie@Production – jovie',
  });
  assert.equal(parseTarget('gh:JovieInc/Jovie').environment, undefined);
  assert.equal(parseTarget('gh-org:JovieInc').org, 'JovieInc');
  assert.deepEqual(parseTarget('cf:jovie-mesh-hub@staging'), {
    kind: 'cf',
    worker: 'jovie-mesh-hub',
    environment: 'staging',
    spec: 'cf:jovie-mesh-hub@staging',
  });
});

test('rejects malformed targets', () => {
  for (const bad of [
    'doppler:prd',
    'vercel:prod',
    'vercel:a:b:production',
    'gh:JovieInc',
    'gh:JovieInc/Jovie@',
    'cf:bad worker',
    'nope',
  ])
    assert.throws(() => parseTarget(bad), undefined, bad);
});

test('value never travels as an argument', () => {
  assert.throws(
    () => parseArgs(['R2_KEY', '--to', 'vercel:production', VALUE]),
    /stdin/
  );
  assert.throws(() => parseArgs(['lower_case', '--to', 'vercel:production']));
  assert.throws(() => parseArgs(['R2_KEY']), /--to/);
  const { targets } = parseArgs([
    'R2_KEY',
    '--to',
    'vercel:production,vercel:preview',
    '--to=cf:jovie-mesh-hub',
  ]);
  assert.deepEqual(
    targets.map(t => t.spec),
    ['vercel:production', 'vercel:preview', 'cf:jovie-mesh-hub']
  );
});

test('builds stdin-reading CLI calls with the right type per environment', () => {
  const prod = commandFor(parseTarget('vercel:production'), 'K');
  assert.equal(prod.cmd, 'vercel');
  assert.deepEqual(prod.args, [
    'env',
    'add',
    'K',
    '--environment',
    'production',
    '--type',
    'secret',
    '--force',
    '--yes',
  ]);
  assert.equal(
    commandFor(parseTarget('vercel:development'), 'K').args[6],
    'config'
  );
  assert.deepEqual(commandFor(parseTarget('vercel:prj_1:preview'), 'K').env, {
    VERCEL_PROJECT_ID: 'prj_1',
  });
  assert.deepEqual(
    commandFor(parseTarget('gh:JovieInc/Jovie@Staging'), 'K').args,
    ['secret', 'set', 'K', '--repo', 'JovieInc/Jovie', '--env', 'Staging']
  );
  assert.deepEqual(commandFor(parseTarget('gh-org:JovieInc'), 'K').args, [
    'secret',
    'set',
    'K',
    '--org',
    'JovieInc',
    '--visibility',
    'private',
  ]);
  assert.deepEqual(
    commandFor(parseTarget('cf:jovie-mesh-hub@staging'), 'K').args,
    ['secret', 'put', 'K', '--name', 'jovie-mesh-hub', '--env', 'staging']
  );
});

test('fans out on stdin, scrubs output, and names every failure', async () => {
  const calls = [];
  const run = async (call, value) => {
    calls.push({ ...call, stdin: value });
    if (call.cmd === 'wrangler')
      return { code: 1, output: `auth error, got ${value}\n` };
    return { code: 0, output: 'Added' };
  };
  const { name, targets } = parseArgs([
    'R2_KEY',
    '--to',
    'vercel:production,gh:JovieInc/Jovie@Production – jovie,cf:jovie-mesh-hub',
  ]);
  const rows = await setSecret({ name, targets, value: VALUE, run });
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.stdin, VALUE);
    assert.ok(!call.args.some(a => a.includes(VALUE)));
  }
  assert.deepEqual(
    rows.map(r => r.ok),
    [true, true, false]
  );
  const out = report(name, rows);
  assert.ok(!out.includes(VALUE), 'value leaked into the report');
  assert.match(out, /FAIL {2}R2_KEY -> cf:jovie-mesh-hub \(exit 1\)/);
  assert.match(out, /\[REDACTED\]/);
  assert.match(out, /retry: .*--to "cf:jovie-mesh-hub"/);
});

test('refuses an empty value', async () => {
  await assert.rejects(
    setSecret({
      name: 'K',
      targets: [],
      value: '',
      run: async () => ({ code: 0, output: '' }),
    }),
    /Empty value/
  );
});

test('scrub removes multi-line values line by line', () => {
  const pem = '-----BEGIN KEY-----\nAAAABBBBCCCC\n-----END KEY-----';
  const out = scrub(`echo AAAABBBBCCCC and ${pem}`, pem);
  assert.ok(!out.includes('AAAABBBBCCCC'));
});

test('normalizeValue strips one trailing newline only', () => {
  assert.equal(normalizeValue('abc\n'), 'abc');
  assert.equal(normalizeValue('abc\r\n'), 'abc');
  assert.equal(normalizeValue('a\nb\n\n'), 'a\nb\n');
});

test('spawnWithStdin hands the value to the child on stdin only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'secret-set-'));
  const bin = join(dir, 'fakecli');
  const seen = join(dir, 'seen');
  writeFileSync(
    bin,
    `#!/bin/sh\necho "$@" > "${seen}.args"\ncat > "${seen}"\n`
  );
  chmodSync(bin, 0o755);
  const result = await spawnWithStdin(bin, ['put', 'K'], process.env, VALUE);
  assert.equal(result.code, 0);
  assert.equal(readFileSync(seen, 'utf8'), VALUE);
  assert.equal(readFileSync(`${seen}.args`, 'utf8').trim(), 'put K');
});

test('spawnWithStdin reports a missing CLI instead of throwing', async () => {
  const result = await spawnWithStdin(
    'definitely-not-a-cli',
    [],
    process.env,
    'x'
  );
  assert.equal(result.code, 127);
});
