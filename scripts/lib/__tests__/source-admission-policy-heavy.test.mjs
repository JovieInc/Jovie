import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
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
import {
  proofRun,
  runProofReuse,
  sourceValidationWorkflow,
} from './source-proof-reuse.test-support.mjs';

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
test('trusted UI admission rejects hover-only affordances even when the head lacks the checker', () => {
  const workflow = load(
    readFileSync('.github/workflows/source-validation.yml', 'utf8')
  );
  const step = workflow.jobs.deterministic.steps.find(
    step => step.name === 'Validate UI interaction source from trusted base'
  );
  assert.ok(step, 'UI source rules must run before queue admission');
  assert.equal(
    step.if,
    "matrix.lane == 'components'",
    'metadata reuse must not skip current UI policy'
  );
  const root = mkdtempSync(join(tmpdir(), 'source-ui-bootstrap-'));
  const repo = join(root, 'repo');
  const runner = join(root, 'runner');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  mkdirSync(join(repo, 'apps/web/components'), { recursive: true });
  mkdirSync(runner);
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const component = join(repo, 'apps/web/components/EvidenceLink.tsx');
  try {
    writeFileSync(
      join(repo, 'scripts/design-frontend-skill-check.mjs'),
      readFileSync('scripts/design-frontend-skill-check.mjs')
    );
    writeFileSync(component, 'export const EvidenceLink = () => <span />;\n');
    git('init', '--quiet', '--initial-branch=source-head');
    git('config', 'user.name', 'Source UI guard test');
    git('config', 'user.email', 'source-ui-guard@example.invalid');
    git('add', '.');
    git('commit', '--quiet', '-m', 'trusted UI policy');
    git('branch', 'main');
    git('remote', 'add', 'origin', repo);
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    rmSync(join(repo, 'scripts'), { recursive: true });
    writeFileSync(
      component,
      "export const EvidenceLink = () => <span className='opacity-0 group-hover:opacity-100' />;\n"
    );
    git('add', '--all');
    git('commit', '--quiet', '-m', 'old head with hover-only evidence');
    const invoke = () =>
      spawnSync('/bin/bash', ['-c', step.run], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          BASE_BRANCH: 'main',
          EXPECTED_HEAD: git('rev-parse', 'HEAD'),
          SOURCE_BASE_SHA: git('rev-parse', 'origin/main'),
          SOURCE_GUARD_SHARD: '1/8',
          RUNNER_TEMP: runner,
        },
      });
    const rejected = invoke();
    assert.equal(rejected.status, 1, rejected.stdout + rejected.stderr);
    assert.match(rejected.stdout + rejected.stderr, /FS-006/);
    writeFileSync(
      component,
      "export const EvidenceLink = () => <span className='opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100' />;\n"
    );
    git('add', '.');
    git('commit', '--quiet', '-m', 'make evidence keyboard discoverable');
    const accepted = invoke();
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
    assert.match(accepted.stdout, /0 error\(s\)/);
    const stale = spawnSync('/bin/bash', ['-c', step.run], {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        BASE_BRANCH: 'main',
        EXPECTED_HEAD: '0'.repeat(40),
        RUNNER_TEMP: runner,
      },
    });
    assert.notEqual(
      stale.status,
      0,
      'a head mismatch must fail before policy execution'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test('source admission loads the actual changelog guard from trusted base when an older head lacks it', () => {
  const workflow = load(
    readFileSync('.github/workflows/source-validation.yml', 'utf8')
  );
  const trusted = workflow.jobs.deterministic.steps.find(
    step =>
      step.name === 'Validate customer changelog decision from trusted base'
  );
  const source = workflow.jobs.deterministic.steps.find(
    step => step.name === 'Run deterministic source contract'
  );
  const script = (
    trusted?.run ??
    source.run
      .split('\n')
      .find(line => line.includes('node scripts/changelog-source-guard.mjs'))
  ).replace(/\$\{\{\s*github.base_ref\s*\}\}/g, 'main');
  const root = mkdtempSync(join(tmpdir(), 'source-guard-bootstrap-'));
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  const runner = join(root, 'runner');
  for (const dir of [repo, bin, runner, join(repo, 'scripts/lib')])
    mkdirSync(dir, { recursive: true });
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  try {
    // Match the workflow's scripts archive so new guard dependencies arrive
    // automatically instead of maintaining a second, incomplete file list.
    cpSync('scripts', join(repo, 'scripts'), { recursive: true });
    git('init', '--quiet');
    git('config', 'user.name', 'Source guard test');
    git('config', 'user.email', 'source-guard@example.invalid');
    git('add', '.');
    git('commit', '--quiet', '-m', 'trusted controls');
    const base = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', base);
    rmSync(join(repo, 'scripts'), { recursive: true });
    mkdirSync(join(repo, 'apps/web/app'), { recursive: true });
    writeFileSync(
      join(repo, 'apps/web/app/page.tsx'),
      'export default function Page() { return null; }\n'
    );
    git('add', '--all');
    git('commit', '--quiet', '-m', 'older implementation head');
    const head = git('rev-parse', 'HEAD');
    writeFileSync(
      join(bin, 'git'),
      '#!/bin/sh\nif [ "$1" = fetch ]; then exit 0; fi\nexec /usr/bin/git "$@"\n',
      { mode: 0o755 }
    );
    writeFileSync(
      join(bin, 'gh'),
      '#!/bin/sh\nprintf "%s" "$CURRENT_PR_JSON"\n',
      { mode: 0o755 }
    );
    const eventPath = join(root, 'event.json');
    writeFileSync(
      eventPath,
      JSON.stringify({
        pull_request: {
          number: 7,
          base: { sha: base },
          head: { sha: head },
          created_at: '2026-10-04T00:00:00Z',
        },
      })
    );
    const run = (body, currentHead = head) =>
      spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          RUNNER_TEMP: runner,
          EXPECTED_HEAD: head,
          GITHUB_EVENT_PATH: eventPath,
          GITHUB_REPOSITORY: 'JovieInc/Jovie',
          // The re-read path: a first attempt judges the event body instead.
          GITHUB_RUN_ATTEMPT: '2',
          CURRENT_PR_JSON: JSON.stringify({ head: { sha: currentHead }, body }),
        },
      });
    const internal = run(
      '<!-- customer-changelog/v1 {"releaseWorthy":false} -->'
    );
    assert.equal(internal.status, 0, internal.stderr);
    const missing = run('');
    assert.notEqual(missing.status, 0);
    assert.match(
      missing.stderr,
      /Customer outcome decision missing or invalid/
    );
    const advanced = run(
      '<!-- customer-changelog/v1 {"releaseWorthy":false} -->',
      'b'.repeat(40)
    );
    assert.notEqual(advanced.status, 0);
    assert.match(advanced.stderr, /PR head advanced/);
    assert.ok(
      workflow.on.pull_request.types.includes('reopened'),
      'reopened recovery must wake exact-head validation'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test('exact-head proof without every successful guard shard at the same base fails closed to full validation', () => {
  /** @type {Array<[string, Partial<Parameters<typeof runProofReuse>[0]>]>} */
  const cases = [
    ['missing 4/4 job', { unitJobConclusion: '' }],
    ['failed 4/4 job', { unitJobConclusion: 'failure' }],
    ['skipped 4/4 job', { unitJobConclusion: 'skipped' }],
    ['wrong base', { proofBase: 'a'.repeat(40) }],
    ['skipped base receipt', { proofStepConclusion: 'skipped' }],
    ['advanced base', { liveBase: 'a'.repeat(40) }],
    ['unreadable base', { liveBase: '' }],
    ['jobs inventory unreadable', { jobsFail: true }],
  ];
  for (const [name, options] of cases) {
    const result = runProofReuse({
      runs: [proofRun(400, 'success')],
      ...options,
    });
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
    // proof_run stays for diagnosis; reuse stays false so every shard qualifies.
    assert.equal(result.output, 'reuse=false\nproof_run=400\n', name);
    assert.match(result.ghLog, /actions\/runs\/400\/jobs/, name);
  }
});
test('UI-path axe gate blocks PR Ready and stays quiet for non-UI diffs', () => {
  const workflow = sourceValidationWorkflow();
  const job = workflow.jobs.a11y;
  assert.equal(job.name, 'A11y (UI paths)');
  assert.equal(job['continue-on-error'], undefined);
  assert.equal(job.if, undefined);
  assert.deepEqual(workflow.jobs.ready.needs, [
    'deterministic',
    'security',
    'migration',
    'coverage',
    'unit',
    'a11y',
    'visual',
    'source-base',
  ]);
  const run = job.steps.find(
    step => step.name === 'Run rendered WCAG 2.2 AA gate'
  );
  assert.match(run.run, /playwright\.a11y-gate\.config\.ts/);
  assert.match(run.if, /steps\.scope\.outputs\.ui == 'true'/);
  assert.equal(run['continue-on-error'], undefined);
  assert.match(
    workflow.jobs.deterministic.steps.find(
      step => step.name === 'Run deterministic source contract'
    ).run,
    /node apps\/web\/scripts\/a11y-wcag-standard-check\.cjs/
  );
  const script = job.steps
    .find(step => step.id === 'scope')
    .run.replace(/\$\{\{\s*github\.base_ref\s*\}\}/g, 'main');
  const root = mkdtempSync(join(tmpdir(), 'source-a11y-scope-'));
  const repo = join(root, 'repo');
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const write = path => {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), `${path}\n`);
  };
  try {
    git('init', '--quiet', '--initial-branch=main');
    git('config', 'user.name', 'A11y scope test');
    git('config', 'user.email', 'a11y-scope@example.invalid');
    write('README.md');
    git('add', '.');
    git('commit', '--quiet', '-m', 'base');
    git('remote', 'add', 'origin', repo);
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    const scope = paths => {
      git('checkout', '--quiet', '-B', 'head', 'origin/main');
      for (const path of paths) write(path);
      git('add', '.');
      git('commit', '--quiet', '--allow-empty', '-m', 'head');
      const output = join(root, `output-${Math.random()}`);
      const result = spawnSync('/bin/bash', ['-c', script], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          EXPECTED_HEAD: git('rev-parse', 'HEAD'),
          GITHUB_OUTPUT: output,
        },
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return readFileSync(output, 'utf8');
    };
    assert.match(scope(['README.md']), /ui=false/);
    assert.match(scope(['apps/web/lib/billing/plan.ts']), /ui=false/);
    assert.match(scope(['apps/web/components/Button.tsx']), /ui=true/);
    assert.match(scope(['docs/ACCESSIBILITY.md']), /ui=true/);
    assert.match(
      scope(['apps/web/lib/a11y-gates/wcag-standard.cjs']),
      /ui=true/
    );
    assert.match(
      scope(['apps/web/scripts/a11y-wcag-standard-check.cjs']),
      /ui=true/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
