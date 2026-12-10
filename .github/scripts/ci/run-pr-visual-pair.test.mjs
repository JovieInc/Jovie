import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(
  new URL('./run-pr-visual-pair.sh', import.meta.url)
);

test('both visual suites start independently and finish before the gate returns', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'visual-pair-'));
  try {
    const result = spawnSync(
      'bash',
      [
        '-e',
        '-c',
        `
          source "$1"
          first() {
            touch first-started
            for i in {1..200}; do
              if [[ -f second-started ]]; then echo first-complete; return; fi
              sleep 0.01
            done
            return 9
          }
          second() {
            touch second-started
            for i in {1..200}; do
              if [[ -f first-started ]]; then echo second-complete; return; fi
              sleep 0.01
            done
            return 9
          }
          run_pr_visual_pair first second
          echo gate-complete
        `,
        'fixture',
        helper,
      ],
      { cwd, encoding: 'utf8', timeout: 10_000 }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n').slice(0, 2).sort(), [
      'first-complete',
      'second-complete',
    ]);
    assert.match(result.stdout, /gate-complete\n$/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('either visual suite can fail the gate without dropping its sibling', () => {
  for (const failing of ['first', 'second']) {
    const result = spawnSync(
      'bash',
      [
        '-e',
        '-c',
        `
          source "$1"
          first() { echo first-ran; [[ "$FAILING_SUITE" != first ]]; }
          second() { echo second-ran; [[ "$FAILING_SUITE" != second ]]; }
          run_pr_visual_pair first second
          echo gate-complete
        `,
        'fixture',
        helper,
      ],
      {
        encoding: 'utf8',
        timeout: 10_000,
        env: { ...process.env, FAILING_SUITE: failing },
      }
    );
    assert.equal(result.status, 1, result.stderr);
    const lines = result.stdout.trim().split('\n');
    assert.ok(lines.includes('first-ran'));
    assert.ok(lines.includes('second-ran'));
    assert.ok(!lines.includes('gate-complete'));
    assert.ok(
      lines.includes(
        `::error::Visual suite '${failing}' failed with exit code 1`
      )
    );
  }
});
