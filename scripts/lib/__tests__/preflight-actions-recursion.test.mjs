import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pushScratchRef } from '../preflight-actions.mjs';

const sha = 'expected-sha';

test('pushScratchRef handles first push, idempotent existing ref without pushing, and rejects mismatched sha', async () => {
  const ref = `refs/preflight/${sha}`;
  const scratch = results => {
    const calls = [];
    return {
      calls,
      run: () =>
        pushScratchRef({
          sha,
          env: {},
          sleep: async () => {},
          git: args => {
            calls.push(args[0]);
            return results[calls.length - 1];
          },
        }),
    };
  };
  const first = scratch([{ status: 2 }, { status: 0 }]);
  assert.equal(await first.run(), 0);
  assert.deepEqual(first.calls, ['ls-remote', 'push']);
  const idempotent = scratch([{ status: 0, stdout: `${sha}\t${ref}\n` }]);
  assert.equal(await idempotent.run(), 0);
  assert.deepEqual(idempotent.calls, ['ls-remote']);
  const mismatched = scratch([
    { status: 0, stdout: `different-sha\t${ref}\n` },
  ]);
  assert.equal(await mismatched.run(), 1);
  assert.deepEqual(mismatched.calls, ['ls-remote']);
});

test('pre-push hook budgets recursion defensively while allowing nested scratch-only pushes', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pre-push-recursion-'));
  const hook = fileURLToPath(
    new URL('../../../.husky/pre-push', import.meta.url)
  );
  // The test itself may run inside a pre-push hook on a developer machine, so
  // strip any inherited recursion state from the top-level environment.
  const baseEnv = { ...process.env };
  delete baseEnv.JOVIE_PRE_PUSH_DEPTH;
  delete baseEnv.JOVIE_PREFLIGHT_SCRATCH_PUSH;
  const gateCalls = path.join(root, 'gate-calls.log');
  const nestedStatus = path.join(root, 'nested-status.log');
  const lines = file =>
    (existsSync(file) ? readFileSync(file, 'utf8') : '')
      .split('\n')
      .filter(Boolean);
  try {
    mkdirSync(path.join(root, 'scripts/hooks'), { recursive: true });
    const lfs = path.join(root, 'git-lfs');
    writeFileSync(lfs, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(
      path.join(root, 'scripts/hooks/pre-push-gate.sh'),
      [
        '#!/bin/sh',
        '# Records one gate entry, then replays nested pre-push invocations',
        '# (NESTED_INPUT / NESTED_SCRATCH / NESTED_TWICE) whose exit codes are',
        '# logged so the JS side can assert on each nested result.',
        'echo called >> gate-calls.log',
        'run_nested() {',
        '  printf \'%s\' "$1" | JOVIE_PREFLIGHT_SCRATCH_PUSH="$NESTED_SCRATCH" sh "$HOOK"',
        '  nested=$?',
        '  echo "$nested" >> nested-status.log',
        '  return "$nested"',
        '}',
        'gate_status=0',
        'run_nested "$NESTED_INPUT" || gate_status=$?',
        'if [ "$NESTED_TWICE" = "1" ]; then',
        '  run_nested "$NESTED_SECOND_INPUT" || gate_status=$?',
        'fi',
        'exit "$gate_status"',
        '',
      ].join('\n')
    );
    writeFileSync(
      path.join(root, 'scripts/hooks/warden-local-review.sh'),
      '#!/bin/sh\nexit 0\n',
      { mode: 0o755 }
    );
    const invoke = (input, extra = {}) => {
      rmSync(gateCalls, { force: true });
      rmSync(nestedStatus, { force: true });
      return spawnSync('sh', [hook], {
        cwd: root,
        input,
        encoding: 'utf8',
        env: {
          ...baseEnv,
          PATH: `${root}${path.delimiter}${process.env.PATH}`,
          HOOK: hook,
          ...extra,
        },
      });
    };
    // Case 1: nested scratch-only push and nested idempotent empty-stdin retry
    // both succeed without re-entering the gate.
    const scratchPush = invoke('HEAD sha refs/heads/feature zero\n', {
      NESTED_SCRATCH: '1',
      NESTED_INPUT: 'HEAD sha refs/preflight/sha zero\n',
      NESTED_TWICE: '1',
      NESTED_SECOND_INPUT: '',
    });
    assert.equal(scratchPush.status, 0);
    assert.deepEqual(lines(nestedStatus), ['0', '0']);
    assert.equal(lines(gateCalls).length, 1);
    // Case 2: a nested normal-ref push without the scratch opt-in fails closed
    // instead of recursing into the gate.
    const normalPush = invoke('HEAD sha refs/heads/feature zero\n', {
      NESTED_INPUT: 'HEAD sha refs/heads/feature zero\n',
    });
    assert.equal(normalPush.status, 1);
    assert.match(normalPush.stderr, /recursive pre-push/i);
    assert.equal(lines(gateCalls).length, 1);
    // Case 3: a nested mixed push with the scratch opt-in still fails closed
    // once a real ref rides along.
    const mixedPush = invoke('HEAD sha refs/heads/feature zero\n', {
      NESTED_SCRATCH: '1',
      NESTED_INPUT:
        'HEAD sha refs/preflight/sha zero\nHEAD sha refs/heads/feature zero\n',
    });
    assert.equal(mixedPush.status, 1);
    assert.match(mixedPush.stderr, /recursive pre-push/i);
    assert.equal(lines(gateCalls).length, 1);
    // Case 4: a non-numeric JOVIE_PRE_PUSH_DEPTH fails closed before the gate.
    const bogusDepth = invoke('HEAD sha refs/heads/feature zero\n', {
      NESTED_INPUT: 'HEAD sha refs/heads/feature zero\n',
      JOVIE_PRE_PUSH_DEPTH: 'bogus',
    });
    assert.equal(bogusDepth.status, 1);
    assert.match(bogusDepth.stderr, /invalid JOVIE_PRE_PUSH_DEPTH/i);
    assert.equal(lines(gateCalls).length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
