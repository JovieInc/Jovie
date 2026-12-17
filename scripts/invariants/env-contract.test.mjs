import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  checkStatic,
  evaluateStore,
  isRuntimeSource,
  keysInSource,
  presenceFromVercel,
} from '../env-contract/lib.mjs';
import { run as runStore } from '../env-contract/store-check.mjs';
import { formatContract } from './env-contract.mjs';

const SECRET_VALUE = 'whsec_never_print_this_value';
const contractWith = (keys, platform = ['NODE_ENV']) => ({
  schema: 'jovie.env-contract/v1',
  store: 'vercel:jovie',
  note: 'test',
  keys,
  platform,
});

test('reads are found in direct, bracket and schema forms; dynamic prefixes are not keys', () => {
  const source = [
    'const a = process.env.STRIPE_WEBHOOK_SECRET;',
    "const b = process.env['NEW_KEY'];",
    'const c = process.env[`PREFIX_${name}`];',
    'const d = process.env.DYNAMIC_${x};',
  ].join('\n');
  assert.deepEqual(
    [...keysInSource('apps/web/lib/a.ts', source).keys()],
    ['STRIPE_WEBHOOK_SECRET', 'NEW_KEY']
  );
  const schema = 'export const S = z.object({\n  SCHEMA_KEY: z.string(),\n});';
  assert.deepEqual(
    [...keysInSource('apps/web/lib/env-server-schema.ts', schema).keys()],
    ['SCHEMA_KEY']
  );
});

test('only code that ships in the app counts as a read', () => {
  assert.equal(
    isRuntimeSource('apps/web/app/api/stripe/webhooks/route.ts'),
    true
  );
  for (const file of [
    'apps/web/tests/unit/x.test.ts',
    'apps/web/lib/foo.spec.ts',
    'apps/web/scripts/validate-env.ts',
    'apps/web/vitest.config.mts',
    'apps/web/README.md',
  ]) {
    assert.equal(isRuntimeSource(file), false, file);
  }
});

test('static check fails when code reads a key the contract does not declare', () => {
  const result = checkStatic({
    contract: contractWith({
      DATABASE_URL: { required: ['production', 'preview'] },
    }),
    pendingBaseline: { keys: ['LEGACY_KEY'] },
    reads: new Map([
      ['DATABASE_URL', 'apps/web/lib/db.ts:1'],
      ['LEGACY_KEY', 'apps/web/lib/old.ts:4'],
      ['NODE_ENV', 'apps/web/lib/env.ts:2'],
      ['BRAND_NEW_KEY', 'apps/web/lib/new.ts:9'],
    ]),
  });
  assert.equal(result.errors.length, 1);
  assert.match(
    result.errors[0],
    /BRAND_NEW_KEY is read at apps\/web\/lib\/new\.ts:9/
  );
});

test('a declared key needs environments, or an optional reason', () => {
  const reads = new Map([['MAYBE', 'apps/web/lib/a.ts:1']]);
  const bare = checkStatic({
    contract: contractWith({ MAYBE: { required: [] } }),
    pendingBaseline: { keys: [] },
    reads,
  });
  assert.match(bare.errors.join('\n'), /MAYBE has no required environments/);
  const reasoned = checkStatic({
    contract: contractWith({
      MAYBE: { required: [], optional: 'feature stays off when unset' },
    }),
    pendingBaseline: { keys: [] },
    reads,
  });
  assert.deepEqual(reasoned.errors, []);
  const typo = checkStatic({
    contract: contractWith({ MAYBE: { required: ['prod'] } }),
    pendingBaseline: { keys: [] },
    reads,
  });
  assert.match(typo.errors.join('\n'), /unknown environment prod/);
});

test('a key declared in the contract must leave the pending baseline', () => {
  const result = checkStatic({
    contract: contractWith({ LEGACY_KEY: { required: ['production'] } }),
    pendingBaseline: { keys: ['LEGACY_KEY'] },
    reads: new Map([['LEGACY_KEY', 'apps/web/lib/old.ts:4']]),
  });
  assert.match(
    result.errors.join('\n'),
    /LEGACY_KEY is now declared in the contract/
  );
});

test('branch-scoped Vercel vars do not count as set for the environment', () => {
  const presence = presenceFromVercel([
    { key: 'A', target: ['production', 'preview'] },
    { key: 'B', target: ['preview'], gitBranch: 'feature-x' },
  ]);
  assert.deepEqual([...presence.get('A')].sort(), ['preview', 'production']);
  assert.equal(presence.has('B'), false);
});

test('only requirements the PR introduces block; older gaps are reported', () => {
  const base = contractWith({ OLD_KEY: { required: ['production'] } });
  const head = contractWith({
    OLD_KEY: { required: ['production', 'preview'] },
    NEW_KEY: { required: ['production'] },
  });
  const presence = new Map([['NEW_KEY', new Set(['production'])]]);
  const { blocking, existing } = evaluateStore({
    baseContract: base,
    headContract: head,
    presence,
  });
  assert.deepEqual(blocking, [{ key: 'OLD_KEY', environment: 'preview' }]);
  assert.deepEqual(existing, [{ key: 'OLD_KEY', environment: 'production' }]);
});

function fixtureRoot(contract) {
  const root = mkdtempSync(path.join(tmpdir(), 'env-contract-'));
  mkdirSync(path.join(root, 'scripts/env-contract'), { recursive: true });
  writeFileSync(
    path.join(root, 'scripts/env-contract/contract.json'),
    formatContract(contract)
  );
  return root;
}

function vercelReturning(envs) {
  return async (url, init) => {
    assert.match(
      String(url),
      /^https:\/\/api\.vercel\.com\/v10\/projects\/prj_test\/env\?/
    );
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer tok');
    return new Response(JSON.stringify({ envs }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

/**
 * @param {{ base: object | null, head: object, envs?: object[], env?: Record<string, string>, fetchImpl?: any, baseExists?: boolean }} options
 */
async function storeRun({
  base,
  head,
  envs = [],
  env = {},
  fetchImpl,
  baseExists = false,
}) {
  const root = fixtureRoot(head);
  const lines = [];
  const summaryPath = path.join(root, 'summary.md');
  const code = await runStore({
    root,
    argv: ['--base', 'base-sha'],
    env: {
      VERCEL_TOKEN: 'tok',
      VERCEL_PROJECT_ID: 'prj_test',
      VERCEL_ORG_ID: 'team_x',
      ...env,
    },
    fetchImpl: fetchImpl ?? vercelReturning(envs),
    log: line => lines.push(line),
    readBase: () => (base ? JSON.stringify(base) : null),
    hasRevision: () => baseExists,
    summaryPath,
    attempts: 1,
  });
  return {
    code,
    output: `${lines.join('\n')}\n${readFileSync(summaryPath, 'utf8')}`,
  };
}

test('the gate fails a PR that adds a key missing from Vercel, and never prints values', async () => {
  const base = contractWith({
    DATABASE_URL: { required: ['production', 'preview'] },
  });
  const head = contractWith({
    DATABASE_URL: { required: ['production', 'preview'] },
    STRIPE_WEBHOOK_SECRET: { required: ['production', 'preview'] },
  });
  const envs = [
    {
      key: 'DATABASE_URL',
      target: ['production', 'preview'],
      value: SECRET_VALUE,
      type: 'encrypted',
    },
    {
      key: 'STRIPE_WEBHOOK_SECRET',
      target: ['production'],
      value: SECRET_VALUE,
      type: 'sensitive',
    },
  ];
  const { code, output } = await storeRun({ base, head, envs });
  assert.equal(code, 1);
  assert.match(
    output,
    /STRIPE_WEBHOOK_SECRET is required in preview by this PR but is not set in Vercel/
  );
  assert.doesNotMatch(output, new RegExp(SECRET_VALUE));
});

test('the gate passes once the key is set in every required environment', async () => {
  const head = contractWith({
    STRIPE_WEBHOOK_SECRET: { required: ['production', 'preview'] },
  });
  const envs = [
    {
      key: 'STRIPE_WEBHOOK_SECRET',
      target: ['production', 'preview'],
      value: SECRET_VALUE,
    },
  ];
  const { code, output } = await storeRun({
    base: contractWith({}),
    head,
    envs,
  });
  assert.equal(code, 0);
  assert.match(output, /Every declared requirement is set/);
});

test('a legacy gap warns without blocking an unrelated PR', async () => {
  const contract = contractWith({ LEGACY: { required: ['production'] } });
  const { code, output } = await storeRun({
    base: contract,
    head: contract,
    envs: [],
  });
  assert.equal(code, 0);
  assert.match(output, /::warning::1 env gaps predate this PR/);
});

test('a Vercel outage degrades for PRs that add nothing, and blocks PRs that add requirements', async () => {
  const down = async () => new Response('{}', { status: 503 });
  const contract = contractWith({ LEGACY: { required: ['production'] } });
  const calm = await storeRun({
    base: contract,
    head: contract,
    fetchImpl: down,
  });
  assert.equal(calm.code, 0);
  assert.match(calm.output, /Degraded: Vercel env listing failed \(HTTP 503\)/);
  const adding = await storeRun({
    base: contract,
    head: contractWith({
      LEGACY: { required: ['production'] },
      NEW_KEY: { required: ['preview'] },
    }),
    fetchImpl: down,
  });
  assert.equal(adding.code, 1);
  assert.match(adding.output, /cannot confirm: NEW_KEY \(preview\)/);
});

test('without a Vercel token, only PRs that add requirements are blocked', async () => {
  const contract = contractWith({ LEGACY: { required: ['production'] } });
  const skipped = await storeRun({
    base: contract,
    head: contract,
    env: { VERCEL_TOKEN: '' },
  });
  assert.equal(skipped.code, 0);
  const blocked = await storeRun({
    base: contractWith({}),
    head: contract,
    env: { VERCEL_TOKEN: '' },
  });
  assert.equal(blocked.code, 1);
});

test('the repository contract parses and passes the static check', async () => {
  const { run } = await import('./env-contract.mjs');
  const errors = [];
  const code = run({
    argv: [],
    log: () => {},
    error: line => errors.push(line),
  });
  assert.equal(code, 0, errors.join('\n'));
});

test('launch run: a base with no contract blocks nothing and lists gaps as existing', async () => {
  const head = contractWith({
    DATABASE_URL: { required: ['production', 'preview'] },
    AI_KEY: { required: ['production'] },
  });
  const envs = [{ key: 'DATABASE_URL', target: ['production', 'preview'] }];
  const launch = await storeRun({ base: null, head, envs, baseExists: true });
  assert.equal(launch.code, 0);
  assert.match(launch.output, /Launch run/);
  assert.match(launch.output, /AI_KEY/);
  // An unreadable base revision is not a launch: the gap still blocks.
  const unknown = await storeRun({ base: null, head, envs, baseExists: false });
  assert.equal(unknown.code, 1);
});

test('--write deletes the pending baseline once every key is declared', async () => {
  const { run } = await import('./env-contract.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'env-contract-write-'));
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  write('apps/web/package.json', JSON.stringify({ dependencies: {} }));
  write('apps/web/lib/a.ts', 'export const a = process.env.DECLARED_KEY;\n');
  write(
    'scripts/env-contract/contract.json',
    JSON.stringify(contractWith({ DECLARED_KEY: { required: ['production'] } }))
  );
  write(
    'scripts/env-contract/pending-review.baseline.gen.json',
    JSON.stringify({ keys: ['DECLARED_KEY'] })
  );
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  const quiet = { log: () => {}, error: () => {} };
  assert.equal(run({ root, argv: ['--write'], ...quiet }), 0);
  assert.equal(
    existsSync(
      path.join(root, 'scripts/env-contract/pending-review.baseline.gen.json')
    ),
    false
  );
  assert.equal(run({ root, argv: [], ...quiet }), 0);
});
