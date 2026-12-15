import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(
  new URL('./check-invalidation.sh', import.meta.url)
);

test('a trusted revocation remains blocking after canonical ownership returns', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lease-revoked-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/bash
if [[ "$*" == *'actions/artifacts?'* ]]; then
  [[ "$FAIL" != list ]] || exit 1
  printf '%s\\n' "$LISTING"
else
  [[ "$FAIL" != run ]] || exit 1
  printf '%s\\n' "$WRITER_PATH"
fi
`,
    { mode: 0o700 }
  );
  const proof = (artifacts, writer, failure = '') =>
    spawnSync('bash', [checker, '50', '2'], {
      env: {
        PATH: `${dir}:${dirname(process.execPath)}:/usr/bin:/bin`,
        JOVIE_API_STATE_DIR: dir,
        GITHUB_REPOSITORY: 'example/repo',
        LISTING: JSON.stringify([{ artifacts }]),
        WRITER_PATH: writer,
        FAIL: failure,
      },
    }).status;
  const name = 'production-alias-invalid-50-2';
  const rows = [{ name, workflow_run: { head_branch: 'main', id: 51 } }];
  const controller = '.github/workflows/production-controller.yml';
  assert.equal(proof(rows, controller), 1);
  assert.equal(proof(rows, '.github/workflows/ci.yml'), 0);
  assert.equal(proof([], controller), 0);
  assert.equal(proof(rows, controller, 'list'), 1);
  assert.equal(proof(rows, controller, 'run'), 1);
});
