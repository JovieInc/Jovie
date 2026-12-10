import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(
  new URL('./check-invalidation.sh', import.meta.url)
);

test('incident filing failure is not masked when enforcement is off', () => {
  const action = readFileSync(new URL('./action.yml', import.meta.url), 'utf8');
  const incident = action
    .split('\n    - ')
    .find(step => step.includes('/incident.mjs'));
  assert.ok(incident);
  assert.match(incident, /failure_subtype == 'external_alias_mutation'/);
  assert.doesNotMatch(incident, /continue-on-error:/);
});

test('the trusted Node primer never falls back to the GitHub manifest or an unverified binary', t => {
  const source = readFileSync(new URL('./action.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /actions\/setup-node@/);
  assert.match(
    source,
    /id: check\n\s+if: .*steps\.pinned-node\.outcome == 'success'/
  );
  const primer = source
    .match(
      /    - id: pinned-node\n      shell: bash\n      run: \|\n((?: {8}.*\n)+)/
    )?.[1]
    .replace(/^ {8}/gm, '');
  assert.ok(primer);
  const dir = mkdtempSync(join(tmpdir(), 'lease-toolcache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const toolDir = join(dir, 'node', '24.22.3', process.arch);
  const bin = join(toolDir, 'bin');
  const primerDir = join(dir, '.github/actions/prime-node-toolcache');
  const path = join(dir, 'github-path');
  mkdirSync(primerDir, { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(dir, '.nvmrc'), '24.22.3\n');
  writeFileSync(join(primerDir, 'prime.sh'), 'exit 0\n');
  const run = () =>
    spawnSync('bash', ['-c', primer], {
      env: {
        PATH: '/usr/bin:/bin',
        PRODUCTION_ALIAS_LEASE_POLICY_ROOT: dir,
        RUNNER_TOOL_CACHE: dir,
        GITHUB_PATH: path,
      },
    }).status;
  assert.equal(run(), 1);
  writeFileSync(`${toolDir}.complete`, '');
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nprintf "v22.0.0\\n"\n', {
    mode: 0o700,
  });
  assert.equal(run(), 1);
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nprintf "v24.22.3\\n"\n', {
    mode: 0o700,
  });
  assert.equal(run(), 0);
  assert.equal(readFileSync(path, 'utf8'), `${bin}\n`);
});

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
