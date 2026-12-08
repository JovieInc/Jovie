import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dump, load } from 'js-yaml';
import {
  ACTION,
  ALLOWLIST,
  checkWorkflow,
  main,
} from './stripe-test-key-guard.mjs';

const path = '.github/workflows/fixture.yml';
const api = '${{ secrets.STRIPE_SECRET_KEY }}';
const webhook = '${{ secrets.STRIPE_WEBHOOK_SECRET }}';
const checkout = { uses: `actions/checkout@${'a'.repeat(40)}` };
const assertion = () => ({
  uses: ACTION,
  with: { 'api-key-env': 'API_KEY', 'webhook-secret-env': 'SIGNER' },
  env: { API_KEY: api, SIGNER: webhook },
});
/** @param {Array<Record<string, any>>} [steps] @returns {Record<string, any>} */
const workflow = (steps = [checkout, assertion()]) => ({
  jobs: {
    test: {
      steps: [
        ...steps,
        {
          run: 'true',
          env: { STRIPE_SECRET_KEY: api, STRIPE_WEBHOOK_SECRET: webhook },
        },
      ],
    },
  },
});
const check = (value, file = path) => checkWorkflow(file, dump(value));
const action = /** @type {{runs: {steps: Array<{run: string}>}}} */ (
  load(
    readFileSync(
      new URL(
        '../.github/actions/assert-stripe-test-key/action.yml',
        import.meta.url
      ),
      'utf8'
    )
  )
);
const runAction = (env = {}) =>
  spawnSync(
    'bash',
    [
      '--noprofile',
      '--norc',
      '-e',
      '-o',
      'pipefail',
      '-c',
      action.runs.steps[0].run,
    ],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        API_KEY_ENV: 'API_KEY',
        WEBHOOK_SECRET_ENV: 'SIGNER',
        API_KEY: 'sk_test_fixture',
        SIGNER: 'whsec_fixture',
        ...env,
      },
    }
  );

test('deliberate red: unguarded job fails and assertion repairs it', () => {
  assert.match(check(workflow([checkout]))[0], /immediately after checkout/);
  assert.deepEqual(check(workflow()), []);
});

test('missing checkout, misplaced, conditional and tolerated assertions fail closed', () => {
  for (const steps of [
    [assertion()],
    [checkout, { run: 'true' }, assertion()],
    [checkout, { ...assertion(), if: 'false' }],
    [checkout, { ...assertion(), 'continue-on-error': true }],
  ])
    assert.match(check(workflow(steps))[0], /unconditional assertion/);
});

test('every secret source is checked, including aliases and bracket notation', () => {
  const value = workflow();
  value.jobs.test.steps.at(-1).env.OTHER = '${{ secrets.STRIPE_OTHER_KEY }}';
  assert.match(check(value).join('\n'), /STRIPE_OTHER_KEY is not covered/);
  value.jobs.test.steps.at(-1).env.PRICE_SIGNER =
    '${{ secrets.STRIPE_PRICE_SIGNING_SECRET }}';
  assert.match(
    check(value).join('\n'),
    /STRIPE_PRICE_SIGNING_SECRET is not covered/
  );
  for (const ref of [
    "${{ secrets['STRIPE_SECRET_KEY'] }}",
    '${{ secrets["STRIPE_SECRET_KEY"] }}',
    '${{ secrets.stripe_secret_key }}',
  ]) {
    const good = workflow();
    good.jobs.test.steps[1].env.API_KEY = ref;
    assert.deepEqual(check(good), []);
  }
  value.jobs.test.steps[1].env.API_KEY =
    "${{ secrets.STRIPE_SECRET_KEY || 'sk_test_dummy' }}";
  assert.match(check(value).join('\n'), /must bind an API key/);
});

test('webhook signers require a real API-key assertion; wrong input/env is rejected', () => {
  for (const change of [
    a => {
      a.with['api-key-env'] = 'MISSING';
    },
    a => {
      a.env.API_KEY = webhook;
    },
    a => {
      a.env.SIGNER = api;
    },
    a => {
      a.with['webhook-secret-env'] = '';
    },
  ]) {
    const value = workflow();
    change(value.jobs.test.steps[1]);
    assert.ok(check(value).length);
  }
});

test('inherited env is checked; secrets cannot be consumed before assertion', () => {
  const value = workflow();
  value.env = value.jobs.test.steps[1].env;
  delete value.jobs.test.steps[1].env;
  assert.deepEqual(check(value), []);
  value.jobs.test.steps[0] = { ...checkout, env: { KEY: api } };
  assert.match(check(value).join('\n'), /before its assertion/);
  value.jobs.other = { steps: [checkout] };
  assert.match(check(value).join('\n'), /fixture.yml:other/);
});

test('API-only jobs pass and price identifiers/comments do not require assertions', () => {
  const value = workflow();
  delete value.jobs.test.steps[1].with['webhook-secret-env'];
  delete value.jobs.test.steps[1].env.SIGNER;
  delete value.jobs.test.steps.at(-1).env.STRIPE_WEBHOOK_SECRET;
  assert.deepEqual(check(value), []);
  assert.deepEqual(
    checkWorkflow(path, '# secrets.STRIPE_SECRET_KEY\njobs: {}'),
    []
  );
  assert.deepEqual(
    check({
      jobs: {
        price: {
          env: { PRICE: '${{ secrets.STRIPE_PRICE_PRO_MONTHLY }}' },
          steps: [checkout],
        },
      },
    }),
    []
  );
  assert.throws(() => checkWorkflow(path, ''), /input is empty/);
  assert.deepEqual(checkWorkflow(path, 'name: fixture'), []);
});

test('allowlist covers only the named production-read job and secret', () => {
  const [key, entry] = Object.entries(ALLOWLIST)[0];
  assert.ok(entry.reason.includes('Production price drift'));
  const [file, id] = key.split(':');
  const job = {
    env: { KEY: '${{ secrets.STRIPE_READONLY_KEY }}' },
    steps: [checkout],
  };
  assert.deepEqual(check({ jobs: { [id]: job } }, file), []);
  assert.ok(check({ jobs: { other: job } }, file).length);
  job.env.OTHER = api;
  assert.ok(check({ jobs: { [id]: job } }, file).length);
});

test('action accepts secret/restricted test keys and optional webhook signer', () => {
  for (const key of ['sk_test_fixture', 'rk_test_fixture']) {
    const result = runAction({ API_KEY: key });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /PASS API_KEY\n/);
    assert.match(result.stdout, /PASS SIGNER\n/);
    assert.ok(
      result.stdout
        .split('\n')
        .filter(line => !line.startsWith('::add-mask::'))
        .every(line => !line.includes(key))
    );
  }
  assert.equal(runAction({ WEBHOOK_SECRET_ENV: '' }).status, 0);
});

test('action rejects live, empty, malformed keys/signers and unsafe variable names without value logs', () => {
  for (const env of [
    { API_KEY: 'sk_live_fixture' },
    { API_KEY: 'rk_live_fixture' },
    { API_KEY: '' },
    { API_KEY: 'sk_test_' },
    { API_KEY: 'pk_test_fixture' },
    { API_KEY: 'sk_test_with space' },
    { SIGNER: '' },
    { SIGNER: 'not_a_signer' },
    { API_KEY_ENV: 'invalid-name' },
    { API_KEY: 'sk_test_fixture%\r\n::notice::injected' },
  ]) {
    const result = runAction(env);
    assert.equal(result.status, 1);
    const logs = result.stdout
      .split('\n')
      .filter(line => !line.startsWith('::add-mask::'))
      .join('\n');
    assert.match(logs, /FAIL/);
    assert.doesNotMatch(logs, /fixture|injected|not_a_signer/);
  }
});

test('CLI fails deliberate-red fixture, reports advisory honestly, and rejects malformed YAML', () => {
  const root = mkdtempSync(join(tmpdir(), 'stripe-key-guard-'));
  const file = join(root, path);
  const script = fileURLToPath(
    new URL('./stripe-test-key-guard.mjs', import.meta.url)
  );
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  try {
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    writeFileSync(file, dump(workflow([checkout])));
    writeFileSync(
      join(root, '.github/workflows/ignored.txt'),
      'not a workflow'
    );
    assert.equal(run().status, 1);
    const advisory = run('--advisory');
    assert.equal(advisory.status, 0);
    assert.match(advisory.stdout, /FAIL.*advisory qualification/);
    writeFileSync(file, 'jobs: [');
    assert.match(run().stderr, /cannot parse workflow/);
    writeFileSync(file, dump(workflow()));
    assert.match(run().stdout, /PASS \(0 violations\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('trusted archive uses source checkout dependencies and handles a head without workflows', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'stripe-key-archive-')));
  const source = join(root, 'source');
  const runner = join(root, 'trusted');
  mkdirSync(source);
  mkdirSync(runner);
  const script = join(runner, 'stripe-test-key-guard.mjs');
  copyFileSync(new URL('./stripe-test-key-guard.mjs', import.meta.url), script);
  const run = () =>
    spawnSync(process.execPath, [script], { cwd: source, encoding: 'utf8' });
  try {
    const empty = run();
    assert.equal(empty.status, 0, empty.stderr);
    assert.equal(main([], source), 0);
    mkdirSync(join(source, '.github'));
    writeFileSync(join(source, '.github/workflows'), 'not a directory');
    assert.throws(() => main([], source), { code: 'ENOTDIR' });
    rmSync(join(source, '.github/workflows'));
    symlinkSync(
      fileURLToPath(new URL('../node_modules/', import.meta.url)),
      join(source, 'node_modules'),
      'dir'
    );
    mkdirSync(join(source, '.github/workflows'), { recursive: true });
    const file = join(source, path);
    writeFileSync(file, dump(workflow([checkout])));
    const red = run();
    assert.equal(red.status, 1);
    assert.match(red.stderr, /immediately after checkout/);
    writeFileSync(file, dump(workflow()));
    const green = run();
    assert.equal(green.status, 0, green.stderr);
    assert.match(green.stdout, /PASS \(0 violations\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
