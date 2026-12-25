import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gitReadEnv } from './source-git-read.test-support.mjs';
import {
  proofRun,
  runProofReuse,
  sourceValidationWorkflow,
} from './source-proof-reuse.test-support.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');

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
          ...gitReadEnv(workflow),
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
        ...gitReadEnv(workflow),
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
          ...gitReadEnv(workflow),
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
  assert.equal(
    job.if,
    "needs.source-base.outputs.verdict != 'success' && needs.source-base.outputs.verdict != 'failure'"
  );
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
          ...gitReadEnv(workflow),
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
