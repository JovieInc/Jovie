import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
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
    // no typescript (test-hygiene). Isolate those unrelated checkers, as pnpm above
    // isolates the other guards, while checking its cwd. The older head
    // deletes scripts/, so the real art-direction, ICP-language, and oasdiff
    // runners are not on that checkout.
    writeFileSync(
      join(bin, 'node'),
      `#!/bin/sh
case "$*" in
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
test('trusted source-read guards see files main added after the PR branched, and name merge conflicts', () => {
  const workflow = load(
    readFileSync('.github/workflows/source-validation.yml', 'utf8')
  );
  const step = workflow.jobs.unit.steps.find(
    step =>
      step.name === 'Validate disk-read source contracts from trusted base'
  );
  assert.ok(step, 'disk-read guards must run before queue admission');
  const script = step.run.replace(/\$\{\{\s*github.base_ref\s*\}\}/g, 'main');
  const root = mkdtempSync(join(tmpdir(), 'source-read-merge-tree-'));
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  const runner = join(root, 'runner');
  for (const dir of [repo, bin, runner]) mkdirSync(dir, { recursive: true });
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const domain = join(repo, 'apps/web/lib/domain');
  const registry = join(domain, 'write-registry.json');
  try {
    mkdirSync(domain, { recursive: true });
    writeFileSync(join(domain, 'a.ts'), 'export const a = 1;\n');
    writeFileSync(join(domain, 'shared.ts'), 'export const s = 0;\n');
    // Stand-in for domain-write-guard: reads a file only main added after the
    // PR branched (the #23313 and #23336 ENOENT on write-registry.json).
    writeFileSync(
      join(bin, 'node'),
      `#!/bin/sh
case "$*" in
  *scripts/domain-write-guard.mjs*)
    [ -f apps/web/lib/domain/write-registry.json ] || { echo "ENOENT write-registry.json" >&2; exit 2; }
    exit 0 ;;
  *scripts/*) exit 0 ;;
esac
exec "$SOURCE_FIXTURE_NODE" "$@"
`,
      { mode: 0o755 }
    );
    writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    git('init', '--quiet', '--initial-branch=source-head');
    git('config', 'user.name', 'Source guard test');
    git('config', 'user.email', 'source-guard@example.invalid');
    git('add', '.');
    git('commit', '--quiet', '-m', 'fork point');
    const fork = git('rev-parse', 'HEAD');
    const archive = execFileSync(
      '/usr/bin/git',
      ['archive', 'HEAD', 'scripts'],
      {
        maxBuffer: 128 * 1024 * 1024,
        cwd: process.cwd(),
      }
    );
    // Trusted base: main gains the guard list and the registry the guard reads.
    git('checkout', '--quiet', '-b', 'main');
    execFileSync('tar', ['-x', '-C', repo], { input: archive });
    writeFileSync(registry, '{}\n');
    writeFileSync(join(domain, 'shared.ts'), 'export const s = "main";\n');
    git('add', '.');
    git('commit', '--quiet', '-m', 'main adds guards and write-registry.json');
    git('remote', 'add', 'origin', repo);
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    // The PR branched before main added them and edits a guard input.
    git('checkout', '--quiet', '--detach', fork);
    writeFileSync(join(domain, 'a.ts'), 'export const a = 2;\n');
    writeFileSync(join(domain, 'shared.ts'), 'export const s = "head";\n');
    git('add', '.');
    git('commit', '--quiet', '-m', 'pr edits a domain writer');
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
          SOURCE_FIXTURE_NODE: process.execPath,
        },
      });
    // shared.ts differs on both sides: a real conflict is named, and does not
    // surface as a confusing guard error.
    const head = git('rev-parse', 'HEAD');
    const conflicted = invoke();
    assert.equal(conflicted.status, 1, conflicted.stdout + conflicted.stderr);
    assert.match(conflicted.stdout, /merge conflict with main/);
    assert.match(conflicted.stdout, /apps\/web\/lib\/domain\/shared\.ts/);
    assert.doesNotMatch(conflicted.stdout, /domain-write-guard: exit/);
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.equal(git('status', '--porcelain'), '');
    // Without the conflict, the guard reads the merge tree and passes.
    writeFileSync(join(domain, 'shared.ts'), 'export const s = "main";\n');
    git('add', '.');
    git('commit', '--quiet', '-m', 'take main shared.ts');
    const clean = git('rev-parse', 'HEAD');
    const merged = invoke();
    assert.equal(merged.status, 0, merged.stdout + merged.stderr);
    assert.match(merged.stdout, /domain-write-guard: exit 0/);
    // The merge is guard input only: HEAD and the working tree stay the PR's.
    assert.equal(git('rev-parse', 'HEAD'), clean);
    assert.equal(git('status', '--porcelain'), '');
    assert.equal(existsSync(registry), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test('source contract rejects a malformed story before queue admission', () => {
  const workflow = load(
    readFileSync('.github/workflows/source-validation.yml', 'utf8')
  );
  const script = workflow.jobs.deterministic.steps
    .find(step => step.name === 'Run deterministic source contract')
    .run.replace(/\$\{\{\s*github.base_ref\s*\}\}/g, 'main');
  const root = mkdtempSync(join(tmpdir(), 'source-story-types-'));
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  const types = join(root, 'types');
  for (const dir of [repo, bin, types]) mkdirSync(dir);
  const story = join(repo, 'PersonCell.stories.ts');
  const calls = join(root, 'pnpm.log');
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  try {
    // Unrelated prerequisites are isolated; the story boundary invokes the
    // real TypeScript compiler rather than returning a canned failure.
    writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(
      join(bin, 'pnpm'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "$FIXTURE_CALLS"
case "$*" in
  '--filter @jovie/web run typecheck:stories')
    exec "$FIXTURE_NODE" "$FIXTURE_TSC" --noEmit --strict --skipLibCheck --typeRoots "$FIXTURE_TYPES" "$FIXTURE_STORY" ;;
esac
exit 0
`,
      { mode: 0o755 }
    );
    const writeStory = invalid =>
      writeFileSync(
        story,
        `type PersonCellProps = { name: string };\nconst args: Partial<PersonCellProps> = { name: 'Anonymous Fan'${invalid ? ', anonymous: true' : ''} };\n`
      );
    writeStory(true);
    git('init', '--quiet', '--initial-branch=main');
    git('config', 'user.name', 'Source story type test');
    git('config', 'user.email', 'source-story-types@example.invalid');
    git('add', '.');
    git('commit', '--quiet', '-m', 'malformed story');
    git('remote', 'add', 'origin', repo);
    const invoke = () => {
      writeFileSync(calls, '');
      return spawnSync('/bin/bash', ['-eo', 'pipefail', '-c', script], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          EXPECTED_HEAD: git('rev-parse', 'HEAD'),
          FIXTURE_CALLS: calls,
          FIXTURE_NODE: process.execPath,
          FIXTURE_TSC: createRequire(import.meta.url).resolve(
            'typescript/bin/tsc'
          ),
          FIXTURE_TYPES: types,
          FIXTURE_STORY: story,
        },
      });
    };
    const rejected = invoke();
    assert.notEqual(rejected.status, 0, rejected.stdout + rejected.stderr);
    assert.match(rejected.stdout + rejected.stderr, /TS2353/);
    // Story types check alongside the workspace typecheck; a rejection still
    // stops the contract before any later gate runs.
    const rejectedCalls = readFileSync(calls, 'utf8');
    assert.match(rejectedCalls, /typecheck:stories\n/);
    assert.doesNotMatch(rejectedCalls, /biome:check/);
    writeStory(false);
    git('add', '.');
    git('commit', '--quiet', '-m', 'use supported story props');
    const accepted = invoke();
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
    assert.match(readFileSync(calls, 'utf8'), /component-ship-gate/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
