import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const { load } = createRequire(import.meta.url)('js-yaml');

test('trusted source-read guards reject a deleted test on an old head and execute in the source checkout', () => {
  const workflow = load(
    readFileSync('.github/workflows/source-validation.yml', 'utf8')
  );
  const step = workflow.jobs.unit.steps.find(
    step =>
      step.name === 'Validate disk-read source contracts from trusted base'
  );
  assert.ok(step, 'disk-read guards must run before queue admission');
  const script = step.run.replace(/\$\{\{\s*github.base_ref\s*\}\}/g, 'main');
  const root = mkdtempSync(join(tmpdir(), 'source-read-bootstrap-'));
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  const runner = join(root, 'runner');
  for (const dir of [repo, bin, runner]) mkdirSync(dir, { recursive: true });
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  try {
    const retired = join(repo, 'apps/web/lib/merch/qa-gate.test.ts');
    mkdirSync(join(repo, 'apps/web/lib/merch'), { recursive: true });
    mkdirSync(join(repo, 'apps/web/tests'), { recursive: true });
    const manifest = join(repo, 'apps/web/tests/node-environment-files.json');
    writeFileSync(manifest, '["lib/merch/qa-gate.test.ts"]\n');
    writeFileSync(retired, 'test fixture\n');
    writeFileSync(
      join(bin, 'pnpm'),
      '#!/bin/sh\n[ "$PWD" = "$SOURCE_CHECKOUT" ] || exit 9\ncase "$*" in *node-environment-files.test.ts*) case "$(cat apps/web/tests/node-environment-files.json)" in *qa-gate.test.ts*) test -f apps/web/lib/merch/qa-gate.test.ts ;; *) exit 0 ;; esac ;; *) exit 0 ;; esac\n',
      { mode: 0o755 }
    );
    // This fixture has no launch, profile, art-direction, ICP-language, copy, or oasdiff
    // inventory, no anti-slop registry, no apps/web/lib/domain/write-registry.json,
    // no typescript (test-hygiene). The copied scripts are bootstrap support,
    // not an external-API policy fixture or another script-contract run. Those
    // nested scans took 2.2s and 1.2s per invocation locally (JOV-16231).
    // Isolate these unrelated checkers, as pnpm above isolates the other guards,
    // while checking their cwd. The manifest guard and gate-weakening detector
    // still execute against the real merged fixture. The older head
    // deletes scripts/, so the real art-direction, ICP-language, and oasdiff
    // runners are not on that checkout.
    writeFileSync(
      join(bin, 'node'),
      `#!/bin/sh
case "$*" in
  *scripts/external-api-guard.mjs*|*scripts/model-id-guard.mjs*|*scripts/metric-owners-guard.mjs*|*scripts/ai-call-guard.mjs*|*scripts/cost-hotpath-guard.mjs*|*scripts/subscription-cli-guard.mjs*|*scripts/price-literal-guard.mjs*|*scripts/item-address-guard.mjs*|*scripts/wall-clock-test-guard.mjs*|*scripts/hermetic-ci-guard.mjs*|*scripts/owned-process-guard.mjs*|*scripts/lib/queue-drift-guards.mjs*|*scripts/lib/script-contract-affected.mjs*)
    [ "$PWD" = "$SOURCE_CHECKOUT" ] || exit 9
    exit 0 ;;
  scripts/artist-launch-contract.mjs*|*scripts/artist-launch-contract.test.mjs|*scripts/artist-profile-conformance.mjs*|*scripts/artist-profile-conformance.test.mjs|*scripts/invariants/art-direction/*|*scripts/invariants/icp-language/*|*scripts/invariants/copy-leak/*|*scripts/invariants/oasdiff-breaking-change.mjs*|*scripts/invariants/oasdiff-breaking-change.test.mjs*|*scripts/domain-write-guard.mjs*|scripts/test-hygiene.mjs*|*scripts/anti-slop/*)
    [ "$PWD" = "$SOURCE_CHECKOUT" ] || exit 9
    exit 0 ;;
esac
exec "$SOURCE_FIXTURE_NODE" "$@"
`,
      { mode: 0o755 }
    );
    git('init', '--quiet', '--initial-branch=source-head');
    git('config', 'user.name', 'Source guard test');
    git('config', 'user.email', 'source-guard@example.invalid');
    git('add', '.');
    git('commit', '--quiet', '-m', 'fork point before trusted source guards');
    const fork = git('rev-parse', 'HEAD');
    const archive = execFileSync(
      '/usr/bin/git',
      ['archive', 'HEAD', 'scripts'],
      // scripts/ reached 20.0 MB on 2026-10-21 (ENOBUFS at a 20 MiB cap).
      { maxBuffer: 128 * 1024 * 1024 }
    );
    execFileSync('tar', ['-x', '-C', repo], { input: archive });
    // This synthetic base isolates the web manifest guard and predates the
    // Codex bootstrap contract. Do not turn deletion of its checker scripts
    // into an unrelated deletion of the Codex source/test surface.
    for (const name of readdirSync(join(repo, 'scripts'))) {
      if (name.startsWith('codex-')) rmSync(join(repo, 'scripts', name));
    }
    git('add', '.');
    git('commit', '--quiet', '-m', 'trusted source-read guards');
    git('branch', 'main');
    git('remote', 'add', 'origin', repo);
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    // Checking the fork back out drops scripts/ that main added after the
    // branch. Removing them from the trusted parent would be a pull-request
    // deletion of the invariant suite and the gate detector.
    git('checkout', '--detach', fork);
    rmSync(retired);
    git('add', '--all');
    git('commit', '--quiet', '-m', 'older head deletes a manifest-listed test');
    const invoke = () =>
      spawnSync('/bin/bash', ['-c', script], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_BASE_REF: 'main',
          EXPECTED_HEAD: git('rev-parse', 'HEAD'),
          SOURCE_BASE_SHA: git('rev-parse', 'origin/main'),
          SOURCE_GUARD_SHARD: '1/1',
          RUNNER_TEMP: runner,
          SOURCE_CHECKOUT: repo,
          SOURCE_FIXTURE_NODE: process.execPath,
        },
      });
    const rejected = invoke();
    assert.equal(rejected.status, 1, rejected.stdout + rejected.stderr);
    assert.match(rejected.stdout, /node-environment-files: exit 1/);
    // The merge base is the fork, which has no scripts/. Files main added
    // after that fork are absent from this head and are not deletions.
    // Clearing the merch manifest removes the node-environment failure.
    // The retired merch test is not an invariant test, so the detector passes.
    // A deletion of a gate that existed at the fork is covered by
    // gate-weakening-detector.test.mjs, not by restoring post-fork scripts.
    writeFileSync(manifest, '[]\n');
    git('add', '.');
    git('commit', '--quiet', '-m', 'remove the retired manifest entry');
    const cleared = invoke();
    assert.equal(cleared.status, 0, cleared.stdout + cleared.stderr);
    assert.match(cleared.stdout, /node-environment-files: exit 0/);
    assert.match(cleared.stdout, /anti-slop: exit 0/);
    assert.match(cleared.stdout, /gate-weakening-detector: PASS/);
    assert.doesNotMatch(cleared.stdout, /gate-weakening-detector: FAIL/);
    assert.doesNotMatch(cleared.stdout, /detector-deleted /);
    assert.doesNotMatch(cleared.stdout, /invariant-test-deleted /);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
