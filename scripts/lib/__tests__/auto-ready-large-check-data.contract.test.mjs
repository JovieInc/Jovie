// JOV-18087: a busy head's check data is larger than one command argument may
// be, so the sweep read those drafts as "not-draft" and no push released them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import {
  createGreenSourceController,
  greenPushReceiptCases,
} from './fixtures/green-source-controller.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const head = 'a'.repeat(40);
const scratch = mkdtempSync(join(tmpdir(), 'large-check-data-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

// Linux allows 128 KiB for one argument and macOS 1 MiB for all of them.
const OVER_ARGUMENT_LIMIT = 'x'.repeat(2 * 1024 * 1024);

const names = [
  'PR Ready',
  'Migration Guard',
  'Fork PR Gate',
  'PR Size Guard',
  'check-vercel-function-size',
  'Company guards',
];
const greenChecks = names.map(name => ({
  name,
  bucket: 'pass',
  state: 'SUCCESS',
}));

const listed = (overrides = {}) => ({
  number: 21429,
  isDraft: true,
  baseRefName: 'main',
  headRefName: 'capy/busy-head',
  title: 'fix: busy head',
  labels: [],
  reviewDecision: '',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  ...overrides,
});

const cases = greenPushReceiptCases({ head, other: 'b'.repeat(40), listed });
/** A converted draft whose check suites are over the argument limit. */
function busy(name) {
  const { pr } = cases.find(entry => entry.name === name) ?? {};
  assert.ok(pr, `no receipt case named ${name}`);
  pr.checkSuites.padding = OVER_ARGUMENT_LIMIT;
  return pr;
}
const pushed = busy('an older commit actually pushed after conversion');
const notPushed = busy('a later rerun of an older push');

async function sweep(pr, { checks = greenChecks, env = {} } = {}) {
  const run = createGreenSourceController({
    repoRoot,
    head,
    writerBody: () => 'Ships when green.',
    checks,
  });
  try {
    const result = await run([pr], {
      TARGET_PR: String(pr.number),
      TARGET_HEAD: head,
      MISSED_COHORT: '0',
      ...env,
    });
    assert.equal(result.status, 0, result.stderr);
    return result;
  } finally {
    run.cleanup();
  }
}

test('a push after conversion releases a draft with oversized check suites', async () => {
  const { stdout, stderr } = await sweep(pushed);
  assert.match(stdout, /would mark #21429 ready/, stderr);
});

test('an oversized draft with no push since conversion stays parked', async () => {
  const { stdout, stderr } = await sweep(notPushed);
  assert.match(stdout, /#21429 skip: green-source parked-draft/, stderr);
});

test('an oversized check list is still classified', async () => {
  const red = greenChecks.map((check, i) =>
    i ? check : { ...check, bucket: 'fail', state: 'FAILURE' }
  );
  const pad = checks =>
    checks.map(check => ({ ...check, description: OVER_ARGUMENT_LIMIT }));
  const green = await sweep(listed(), { checks: pad(greenChecks) });
  assert.match(green.stdout, /would mark #21429 ready/, green.stderr);
  const failed = await sweep(listed(), { checks: pad(red) });
  assert.match(failed.stdout, /skip: green-source checks:PR Ready/);
});

/** @type {Array<[string, string, RegExp]>} */
const failedReads = [
  ['push evidence', '--arg repository', /could not read live PR state/],
  ['verdict', '--arg expectedHead', /could not read the PR state or checks/],
];
for (const [step, argument, message] of failedReads)
  test(`a failed ${step} read says so and keeps the draft`, async () => {
    const bashEnv = join(scratch, `${step.replace(' ', '-')}.sh`);
    writeFileSync(
      bashEnv,
      `jq() {
  if [[ "$*" == *"${argument}"* ]]; then
    echo "jq: combining failed" >&2
    return 5
  fi
  command jq "$@"
}
`
    );
    const { stdout, stderr, calls } = await sweep(pushed, {
      env: { BASH_ENV: bashEnv, DRY_RUN: '0' },
    });
    assert.match(stdout, message);
    assert.doesNotMatch(stdout, /not-draft/);
    assert.match(stderr, /jq: combining failed/);
    assert.deepEqual(
      calls.filter(call => call.startsWith('pr ready')),
      []
    );
  });

test('unreadable check suites keep the park and are named in the log', async () => {
  const { stdout, stderr } = await sweep(pushed, {
    env: { FAIL_PUSH_EVIDENCE: '1' },
  });
  assert.match(stdout, /#21429 skip: green-source parked-draft/);
  assert.match(stderr, /could not read check suites for #21429/);
});

test('push-evidence fails on input it cannot read', () => {
  for (const input of ['', '\n', '{"state":']) {
    const result = spawnSync(
      process.execPath,
      [
        join(repoRoot, 'scripts/lib/auto-ready-green-drafts.mjs'),
        'push-evidence',
      ],
      { input, encoding: 'utf8' }
    );
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /push-evidence: unreadable input/);
  }
});
