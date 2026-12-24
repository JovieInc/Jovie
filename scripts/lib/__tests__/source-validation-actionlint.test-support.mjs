import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const WORKFLOWS = "matrix.lane == 'workflows'";
const OLD_GATE = `(${WORKFLOWS}) && (steps.reuse.outputs.reuse != 'true')`;
const SCOPE_ID = 'actionlint_scope';
const NEW_GATE = `${OLD_GATE} && steps.${SCOPE_ID}.outputs.applicable == 'true'`;
const PRIMER = 'Prime workflow download runtime';
const RUNTIME = 'Setup workflow download runtime';
const CACHE = 'Restore pinned actionlint downloads';
const GO = 'Set up Go for source-pinned actionlint';
const LINT = 'Lint changed workflows and actions (actionlint)';
const SCOPE = 'Select changed workflow and action files';
const HASH =
  "hashFiles('.github/actions/prime-node-toolcache/action.yml') != ''";

const select = steps =>
  Object.fromEntries(
    [PRIMER, RUNTIME, CACHE, GO, LINT, SCOPE].map(name => [
      name,
      steps.find(step => step.name === name),
    ])
  );

export function assertActionlintSetup(steps) {
  const parts = select(steps);
  const scope = parts[SCOPE];
  assert.equal(scope?.id, SCOPE_ID);
  assert.equal(scope.if, OLD_GATE);
  const { GIT_READ_TOKEN: _token, ...scopeEnv } = scope.env;
  assert.deepEqual(scopeEnv, {
    EXPECTED_HEAD: '${{ github.event.pull_request.head.sha }}',
    BASE_BRANCH: '${{ github.base_ref }}',
  });
  assert.equal(parts[PRIMER].if, `${NEW_GATE} && ${HASH}`);
  for (const name of [RUNTIME, CACHE, GO, LINT]) {
    assert.equal(parts[name].if, NEW_GATE, name);
    assert.equal(parts[name]['continue-on-error'], undefined, name);
    assert.ok(steps.indexOf(parts[name]) > steps.indexOf(scope), name);
  }
  assert.ok(steps.indexOf(parts[PRIMER]) > steps.indexOf(scope));
  assert.ok(steps.indexOf(parts[PRIMER]) < steps.indexOf(parts[RUNTIME]));
  assert.ok(steps.indexOf(parts[RUNTIME]) < steps.indexOf(parts[LINT]));
  assert.equal(parts[GO].with['go-version'], '1.26.10');
  assert.equal(parts[LINT].env.RELEASE_DOWNLOAD_TOKEN, '${{ github.token }}');
  assert.equal(
    parts[LINT].run,
    'set -euo pipefail\nbash .github/scripts/run-actionlint.sh\n'
  );
  for (const [lane, reuse, applicable, expected] of [
    ['test-types', 'true', undefined, false],
    ['workflows', 'true', undefined, false],
    ['workflows', 'false', 'false', false],
    ['workflows', 'false', 'true', true],
  ]) {
    const context = {
      matrix: { lane },
      steps: {
        reuse: { outputs: { reuse } },
        ...(applicable === undefined
          ? {}
          : { [SCOPE_ID]: { outputs: { applicable } } }),
      },
      hashFiles: () => 'present',
    };
    for (const name of [PRIMER, RUNTIME, CACHE, GO, LINT])
      assert.equal(runInNewContext(parts[name].if, context), expected, name);
  }
}

export function assertActionlintScopeCases(steps, readEnv) {
  const scope = select(steps)[SCOPE];
  const dir = mkdtempSync(join(tmpdir(), 'source-actionlint-scope-'));
  try {
    writeFileSync(
      join(dir, 'git'),
      `#!/bin/sh
case "$*" in
  'rev-parse HEAD') printf '%s\\n' "$ACTUAL_HEAD" ;;
  'fetch --no-tags origin main') test "$FAIL_FETCH" != true ;;
  'merge-base origin/main HEAD') printf '%s\\n' 'base' ;;
  'diff --name-only base HEAD -- .github/workflows .github/actions')
    test "$FAIL_DIFF" != true || exit 128
    printf '%s\\n' "$CHANGED"
    ;;
  *) exit 99 ;;
esac
`,
      { mode: 0o755 }
    );
    for (const { name, extra, expected } of [
      { name: 'unchanged', extra: {}, expected: 'applicable=false\n' },
      {
        name: 'workflow',
        extra: { CHANGED: '.github/workflows/ci.yml' },
        expected: 'applicable=true\n',
      },
      {
        name: 'action',
        extra: { CHANGED: '.github/actions/setup-node-pnpm/action.yml' },
        expected: 'applicable=true\n',
      },
      { name: 'wrong head', extra: { ACTUAL_HEAD: 'other' }, expected: '' },
      { name: 'fetch error', extra: { FAIL_FETCH: 'true' }, expected: '' },
      { name: 'diff error', extra: { FAIL_DIFF: 'true' }, expected: '' },
    ]) {
      const output = join(dir, 'output');
      writeFileSync(output, '');
      const result = spawnSync('bash', ['-c', scope.run], {
        cwd: dir,
        env: {
          ...readEnv,
          PATH: `${dir}:${process.env.PATH}`,
          BASE_BRANCH: 'main',
          ACTUAL_HEAD: 'head',
          EXPECTED_HEAD: 'head',
          GITHUB_OUTPUT: output,
          ...extra,
        },
      });
      assert.equal(result.status === 0, Boolean(expected), name);
      assert.equal(readFileSync(output, 'utf8'), expected, name);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function normalizeActionlintSetup(steps) {
  const parts = select(steps);
  if (!parts[SCOPE]) return;
  assertActionlintSetup(steps);
  for (const name of [CACHE, GO, LINT]) parts[name].if = OLD_GATE;
  parts[PRIMER].if = `${WORKFLOWS} && ${HASH}`;
  parts[RUNTIME].if = WORKFLOWS;
  parts[LINT].env = { ...parts[SCOPE].env, ...parts[LINT].env };
  parts[LINT].run = `set -euo pipefail
test "$(git rev-parse HEAD)" = "$EXPECTED_HEAD"
git fetch --no-tags origin "$BASE_BRANCH"
base_sha="$(git merge-base "origin/$BASE_BRANCH" HEAD)"
if [ -z "$(git diff --name-only "$base_sha" HEAD -- .github/workflows .github/actions)" ]; then
  echo "No workflow or action changes; actionlint not applicable."
  exit 0
fi
bash .github/scripts/run-actionlint.sh
`;
  steps.splice(steps.indexOf(parts[SCOPE]), 3);
  steps.splice(
    steps.findIndex(
      step => step.name === 'Validate performance policy source bindings'
    ),
    0,
    parts[PRIMER],
    parts[RUNTIME]
  );
}
