import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { load as yamlLoad } from 'js-yaml';

it('fails an empty nightly run lookup before download and accepts a real run', () => {
  const workflow =
    /** @type {{jobs: {sweep: {steps: Array<{name: string, run: string}>}}}} */ (
      yamlLoad(
        readFileSync(
          new URL(
            '../../.github/workflows/remediation-sweep.yml',
            import.meta.url
          ),
          'utf8'
        )
      )
    );
  const command = workflow.jobs.sweep.steps.find(
    step => step.name === 'Download latest screen evidence'
  ).run;
  const root = mkdtempSync(join(tmpdir(), 'screen-audit-runs-'));
  try {
    const gh = join(root, 'gh');
    writeFileSync(
      gh,
      `#!/bin/bash
set -euo pipefail
if [ "$1 $2" = 'run list' ]; then
  limit=1
  while [ "$1" != '--jq' ]; do
    if [ "$1" = '--limit' ]; then limit="$2"; fi
    shift
  done
  printf '%s' "$SCREEN_AUDIT_TEST_RUNS" | jq --argjson limit "$limit" '.[:$limit]' | jq -r "$2"
else
  printf '%s' "$3" > "$SCREEN_AUDIT_TEST_DOWNLOAD"
fi
`
    );
    chmodSync(gh, 0o755);
    const download = join(root, 'download.txt');
    const run = runs =>
      spawnSync('bash', ['-c', command], {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${root}:${process.env.PATH}`,
          RUNNER_TEMP: root,
          GITHUB_REPOSITORY: 'JovieInc/Jovie',
          GITHUB_OUTPUT: join(root, 'output.txt'),
          SCREEN_AUDIT_TEST_RUNS: JSON.stringify(runs),
          SCREEN_AUDIT_TEST_DOWNLOAD: download,
        },
      });
    const empty = run([]);
    assert.notEqual(empty.status, 0);
    assert.match(empty.stdout, /No completed Product Screenshots run/);
    assert.equal(existsSync(download), false);
    const cancelled = { databaseId: 126, conclusion: 'cancelled' };
    const skipped = { databaseId: 125, conclusion: 'skipped' };
    const success = { databaseId: 123, conclusion: 'success' };
    const populated = run([cancelled, skipped, success]);
    assert.equal(populated.status, 0, populated.stderr);
    assert.equal(readFileSync(download, 'utf8'), '123');
    const failed = run([
      cancelled,
      { databaseId: 124, conclusion: 'failure' },
      success,
    ]);
    assert.equal(failed.status, 0, failed.stderr);
    assert.equal(readFileSync(download, 'utf8'), '124');
    assert.notEqual(run([cancelled, skipped]).status, 0);
    assert.equal(readFileSync(download, 'utf8'), '124');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
