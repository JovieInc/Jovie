import { execFileSync, spawnSync } from 'node:child_process';
import {
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

// github.event.pull_request.base.sha is not refreshed when a PR head is
// pushed (#18131 saw a three-day-old base right after merging main). Every
// step that diffs a PR against its base must resolve the base itself.

const WORKFLOWS = resolve(import.meta.dirname, '../../../.github/workflows');

/** @param {string} file */
function workflow(file) {
  return file === 'ci.yml'
    ? readCiWorkflowShellSource(join(WORKFLOWS, file))
    : readFileSync(join(WORKFLOWS, file), 'utf8');
}

/** @param {string} file @param {string} job */
function jobBlock(file, job) {
  const text = workflow(file);
  const start = text.indexOf(`\n  ${job}:\n`);
  if (start === -1) throw new Error(`${file}: job "${job}" is missing`);
  const rest = text.slice(start + 1);
  const end = rest.slice(1).search(/\n  [A-Za-z0-9_-]+:\n/u);
  return end === -1 ? rest : rest.slice(0, end + 1);
}

/** Step names repeat across jobs; pass `job` to scope the lookup. */
/** @param {string} file @param {string} name @param {string} [job] */
function step(file, name, job) {
  const block = (job ? jobBlock(file, job) : workflow(file))
    .split(/\n(?=      - name: )/u)
    .find(candidate => candidate.startsWith(`      - name: ${name}\n`));
  if (!block) throw new Error(`${file}: step "${name}" is missing`);
  return block;
}

/** @param {string} file @param {string} name @param {string} [job] */
function stepRunScript(file, name, job) {
  const body = step(file, name, job).match(
    /\n {8}run: \|\n((?: {10}.*\n?)+)/u
  )?.[1];
  if (!body) throw new Error(`${file}: step "${name}" has no run block`);
  return body.replace(/^ {10}/gmu, '');
}

/** @param {string} cwd @param {string[]} args */
function git(cwd, args) {
  return execFileSync('git', args, {
    maxBuffer: 256 * 1024 * 1024,
    cwd,
    encoding: 'utf8',
  }).trim();
}

/** @param {string} cwd @param {string} name */
function commit(cwd, name) {
  writeFileSync(join(cwd, `${name}.txt`), `${name}\n`);
  git(cwd, ['add', '.']);
  git(cwd, ['commit', '-q', '-m', name]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

const dirs = /** @type {string[]} */ ([]);
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * origin/main: root -> main-moves-on
 * feature:     root -> feature-work -> merge(main)
 * The event base SHA stays at `root` (stale) after the PR merges main.
 */
function staleBaseRepo({ mergeMain = true, shallow = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'stale-pr-base-'));
  dirs.push(root);
  const origin = join(root, 'origin');
  const clone = join(root, 'clone');
  execFileSync('git', ['init', '-q', '-b', 'main', origin]);
  git(origin, ['config', 'user.email', 'ci@example.com']);
  git(origin, ['config', 'user.name', 'ci']);
  const staleBase = commit(origin, 'root');
  git(origin, ['checkout', '-q', '-b', 'feature']);
  const forkWork = commit(origin, 'feature-work');
  git(origin, ['checkout', '-q', 'main']);
  const mainTip = commit(origin, 'main-moves-on');
  git(origin, ['checkout', '-q', 'feature']);
  if (mergeMain) git(origin, ['merge', '-q', '--no-edit', 'main']);
  const head = git(origin, ['rev-parse', 'HEAD']);
  // `shallow` mirrors the fetch-depth: 1 checkout the CI fetch step unshallows.
  git(origin, ['config', 'uploadpack.allowFilter', 'true']);
  execFileSync('git', [
    'clone',
    '-q',
    ...(shallow ? ['--depth', '1', '--branch', 'feature'] : []),
    `file://${origin}`,
    clone,
  ]);
  git(clone, ['checkout', '-q', head]);
  const output = join(root, 'github-output');
  writeFileSync(output, '');
  return { clone, output, staleBase, forkWork, mainTip, head };
}

/** @param {string} script @param {string} cwd @param {Record<string, string>} env */
function runStep(script, cwd, env) {
  return spawnSync('bash', ['-c', script], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

/** @param {string} output */
function outputs(output) {
  return Object.fromEntries(
    readFileSync(output, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => line.split('='))
  );
}

/** @param {string} cwd @param {string} base @param {string} head */
function changedFiles(cwd, base, head) {
  return git(cwd, ['diff', '--name-only', `${base}...${head}`])
    .split('\n')
    .filter(Boolean);
}

describe('exact-head coverage diff base (ci.yml)', () => {
  // The base is resolved offline right after the retried base-history fetch,
  // so the blob prefetch replays the ratchet's real diff; later steps consume
  // steps.coverage-base.outputs.sha.
  const FETCH_STEP = 'Fetch base-branch history';
  const RESOLVE_STEP = 'Resolve exact coverage diff base';
  const JOB = 'ci-exact-head-coverage';

  /** Replays the git-retry fetch exactly as ci.yml declares its args. */
  /** @param {string} cwd @param {string} baseBranch */
  function runFetch(cwd, baseBranch) {
    const fetch = /** @type {any} */ (
      yamlLoad(readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8'))
    ).jobs[JOB].steps.find(
      (/** @type {{ name?: string }} */ candidate) =>
        candidate.name === FETCH_STEP
    );
    expect(fetch.uses).toMatch(
      /^JovieInc\/ci\/actions\/git-retry@[a-f0-9]{40}$/
    );
    const args = String(fetch.with.args)
      .trim()
      .split('\n')
      .map(arg =>
        arg.replaceAll("${{ github.base_ref || 'main' }}", baseBranch)
      );
    spawnSync('git', args, { cwd, encoding: 'utf8' });
  }

  /** @param {ReturnType<typeof staleBaseRepo>} repo @param {Record<string, string>} env */
  function runResolve(repo, env) {
    runFetch(repo.clone, env.BASE_BRANCH ?? 'main');
    return runStep(stepRunScript('ci.yml', RESOLVE_STEP, JOB), repo.clone, {
      EVENT_NAME: 'pull_request',
      EXPECTED_HEAD: repo.head,
      MERGE_GROUP_BASE: '',
      BASE_BRANCH: 'main',
      GITHUB_OUTPUT: repo.output,
      ...env,
    });
  }

  it('never diffs coverage against the event base SHA', () => {
    const coverage = workflow('ci.yml').slice(
      workflow('ci.yml').indexOf('  ci-exact-head-coverage:'),
      workflow('ci.yml').indexOf('  ci-a11y:')
    );
    expect(coverage).not.toContain('github.event.pull_request.base.sha');
    expect(step('ci.yml', RESOLVE_STEP, JOB)).toContain('id: coverage-base');
    for (const name of [
      'Verify exact coverage head and diff base',
      'Plan exact-head changed-behavior ratchet',
      'Run exact-head coverage and changed-behavior ratchet',
    ]) {
      expect(step('ci.yml', name, JOB), name).toContain(
        'COVERAGE_BASE: ${{ steps.coverage-base.outputs.sha }}'
      );
    }
    // The V8 shards resolve the same base and plan from the same diff.
    const SHARD_JOB = 'ci-exact-head-coverage-shard';
    expect(step('ci.yml', RESOLVE_STEP, SHARD_JOB)).toContain(
      'id: coverage-base'
    );
    expect(stepRunScript('ci.yml', RESOLVE_STEP, SHARD_JOB)).toBe(
      stepRunScript('ci.yml', RESOLVE_STEP, JOB)
    );
    for (const name of [
      'Verify exact coverage head and diff base',
      'Run exact-head coverage shard',
    ]) {
      expect(step('ci.yml', name, SHARD_JOB), name).toContain(
        'COVERAGE_BASE: ${{ steps.coverage-base.outputs.sha }}'
      );
    }
  });

  it('charges only the PR changes after the PR merged main', () => {
    const repo = staleBaseRepo({ shallow: true });
    const result = runResolve(repo, {});
    expect(result.status, result.stderr).toBe(0);
    // The bug: the stale event base charges main's commit to the PR.
    expect(changedFiles(repo.clone, repo.staleBase, repo.head)).toContain(
      'main-moves-on.txt'
    );
    expect(outputs(repo.output).sha).toBe(repo.mainTip);
    expect(changedFiles(repo.clone, repo.mainTip, repo.head)).toEqual([
      'feature-work.txt',
    ]);
  });

  it('uses the fork point, not the tip, when main advanced past the PR', () => {
    const repo = staleBaseRepo({ mergeMain: false, shallow: true });
    const result = runResolve(repo, {});
    expect(result.status, result.stderr).toBe(0);
    // A tip base would make `vitest --changed` see main's newer file.
    expect(outputs(repo.output).sha).toBe(repo.staleBase);
  });

  it('keeps the exact merge-group base', () => {
    const repo = staleBaseRepo({ shallow: true });
    const ok = runResolve(repo, {
      EVENT_NAME: 'merge_group',
      MERGE_GROUP_BASE: repo.forkWork,
    });
    expect(ok.status, ok.stderr).toBe(0);
    expect(outputs(repo.output).sha).toBe(repo.forkWork);
  });

  it.each([
    { EVENT_NAME: 'pull_request', BASE_BRANCH: 'main;true' },
    { EVENT_NAME: 'pull_request', BASE_BRANCH: 'no-such-base' },
    { EVENT_NAME: 'pull_request', EXPECTED_HEAD: 'stale-base' },
    { EVENT_NAME: 'merge_group', MERGE_GROUP_BASE: 'invalid' },
  ])('fails closed on bad input %j', bad => {
    const repo = staleBaseRepo({ shallow: true });
    const env = { ...bad };
    if (env.EXPECTED_HEAD === 'stale-base') env.EXPECTED_HEAD = repo.staleBase;
    const failed = runResolve(repo, env);
    expect(failed.status, JSON.stringify(bad)).not.toBe(0);
    expect(readFileSync(repo.output, 'utf8')).toBe('');
  });
});

describe('PR visual review routing base (pr-visual-review.yml)', () => {
  const FILE = 'pr-visual-review.yml';
  const ROUTE_STEP = 'Route changed files';

  /** The Route step's base resolution, up to where it hands BASE_SHA on. */
  function resolveScript() {
    const script = stepRunScript(FILE, ROUTE_STEP);
    const cut = script.indexOf('export BASE_SHA\n');
    if (cut === -1)
      throw new Error(`${FILE}: Route step no longer exports BASE_SHA`);
    return `${script.slice(0, cut)}echo "sha=$BASE_SHA" >> "$GITHUB_OUTPUT"\n`;
  }

  it('routes from the base branch tip, not the event base SHA', () => {
    expect(workflow(FILE)).not.toContain('github.event.pull_request.base.sha');
    // Trust boundary: the base comes from the base repository's branch ref.
    expect(step(FILE, ROUTE_STEP)).toContain(
      'BASE_REF: ${{ github.event.pull_request.base.ref }}'
    );
  });

  it('routes only the PR changes after the PR merged main', () => {
    const repo = staleBaseRepo();
    const result = runStep(resolveScript(), repo.clone, {
      BASE_REF: 'main',
      GITHUB_OUTPUT: repo.output,
    });
    expect(result.status, result.stderr).toBe(0);
    const base = outputs(repo.output).sha;
    expect(base).toBe(repo.mainTip);
    expect(changedFiles(repo.clone, base, repo.head)).toEqual([
      'feature-work.txt',
    ]);
  });

  it('fails closed on a malformed or missing base ref', () => {
    const repo = staleBaseRepo();
    for (const ref of ['main;true', 'no-such-base']) {
      writeFileSync(repo.output, '');
      const failed = runStep(resolveScript(), repo.clone, {
        BASE_REF: ref,
        GITHUB_OUTPUT: repo.output,
      });
      expect(failed.status, ref).not.toBe(0);
      expect(readFileSync(repo.output, 'utf8')).toBe('');
    }
  });
});

describe('repository docs ratchet base (repository-docs-shadow.yml)', () => {
  const FILE = 'repository-docs-shadow.yml';
  const RESOLVE_STEP = 'Resolve merge-ref base parent';

  it('triggers only for the complete projection input set, with manual replay', () => {
    const root = resolve(WORKFLOWS, '../..');
    const registry = JSON.parse(
      readFileSync(join(root, 'repository-docs.json'), 'utf8')
    );
    const paths = [
      'repository-docs.json',
      ...registry.entrypoints,
      ...registry.sources.map(item => item.path),
      ...registry.imports.map(item => item.destination),
      registry.output,
      '.github/scripts/repository-docs-ratchet.sh',
      `.github/workflows/${FILE}`,
      'scripts/lib/__tests__/stale-pr-base-sha.test.mjs',
    ].sort();
    const { on: triggers } =
      /** @type {{on: {pull_request: {paths: string[]}, push: {paths: string[], branches: string[]}}}} */ (
        yamlLoad(workflow(FILE))
      );

    expect([...triggers.pull_request.paths].sort()).toEqual(paths);
    expect([...triggers.push.paths].sort()).toEqual(paths);
    expect(triggers.push.branches).toEqual(['main']);
    expect(triggers).toHaveProperty('workflow_dispatch');
    for (const path of paths)
      expect(lstatSync(join(root, path)).isFile()).toBe(true);
  });

  it('ratchets against the merge-ref base parent, not the event base SHA', () => {
    expect(workflow(FILE)).not.toContain('github.event.pull_request.base.sha');
    expect(step(FILE, 'Check source projection')).toContain(
      'BASE_SHA: ${{ steps.parity-base.outputs.sha }}'
    );
  });

  it('resolves the base parent GitHub merged the PR onto', () => {
    const repo = staleBaseRepo();
    // Simulate refs/pull/<n>/merge: current main tip merged with the PR head.
    git(repo.clone, ['config', 'user.email', 'ci@example.com']);
    git(repo.clone, ['config', 'user.name', 'ci']);
    git(repo.clone, ['checkout', '-q', repo.mainTip]);
    git(repo.clone, ['merge', '-q', '--no-ff', '--no-edit', repo.head]);

    const result = runStep(stepRunScript(FILE, RESOLVE_STEP), repo.clone, {
      GITHUB_OUTPUT: repo.output,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(outputs(repo.output).sha).toBe(repo.mainTip);
    expect(outputs(repo.output).sha).not.toBe(repo.staleBase);
  });

  it('fails closed when HEAD is not a two-parent merge ref', () => {
    const repo = staleBaseRepo({ mergeMain: false });
    const failed = runStep(stepRunScript(FILE, RESOLVE_STEP), repo.clone, {
      GITHUB_OUTPUT: repo.output,
    });
    expect(failed.status).not.toBe(0);
    expect(readFileSync(repo.output, 'utf8')).toBe('');
  });
});

describe('uses where a stale event base SHA is acceptable', () => {
  it('secret scan only proves the event base is an ancestor', () => {
    expect(workflow('ci.yml')).toContain(
      '# May be stale (not refreshed on synchronize); the range helper only'
    );
  });
});

describe('base-branch fetch await (ci.yml &base-fetch-await)', () => {
  /** The anchored await script shared by the ci-fast jobs. */
  function awaitScript() {
    const body = workflow('ci.yml').match(
      /\n {8}run: &base-fetch-await \|\n((?: {10}.*\n?|\n)+?)(?= {6}- )/u
    )?.[1];
    if (!body) throw new Error('ci.yml: &base-fetch-await is missing');
    return body.replace(/^ {10}/gmu, '');
  }

  /**
   * origin/main: root -> base-at-checkout -> merged-after-checkout
   * checkout:    merge(base-at-checkout, feature-work), like refs/pull/N/merge
   * The background fetch lands origin/main at merged-after-checkout.
   */
  function racedCheckout() {
    const root = mkdtempSync(join(tmpdir(), 'raced-pr-base-'));
    dirs.push(root);
    const origin = join(root, 'origin');
    const clone = join(root, 'clone');
    execFileSync('git', ['init', '-q', '-b', 'main', origin]);
    git(origin, ['config', 'user.email', 'ci@example.com']);
    git(origin, ['config', 'user.name', 'ci']);
    commit(origin, 'root');
    git(origin, ['checkout', '-q', '-b', 'feature']);
    commit(origin, 'feature-work');
    git(origin, ['checkout', '-q', 'main']);
    const baseAtCheckout = commit(origin, 'base-at-checkout');
    execFileSync('git', ['clone', '-q', `file://${origin}`, clone]);
    git(clone, ['config', 'user.email', 'ci@example.com']);
    git(clone, ['config', 'user.name', 'ci']);
    git(clone, ['checkout', '-q', '--detach', baseAtCheckout]);
    git(clone, ['merge', '-q', '--no-edit', 'origin/feature']);
    const head = git(clone, ['rev-parse', 'HEAD']);
    commit(origin, 'merged-after-checkout');
    git(clone, [
      'fetch',
      '-q',
      'origin',
      '+refs/heads/main:refs/remotes/origin/main',
    ]);
    const fetchDir = join(root, 'fetch');
    execFileSync('mkdir', ['-p', fetchDir]);
    writeFileSync(join(fetchDir, 'status'), '0\n');
    return { clone, fetchDir, head, baseAtCheckout };
  }

  it('pins origin/<base> to the pull_request merge base so later merges are not counted as PR changes', () => {
    const repo = racedCheckout();
    expect(
      git(repo.clone, ['diff', '--name-only', 'origin/main', 'HEAD']).split(
        '\n'
      )
    ).toContain('merged-after-checkout.txt');
    const result = runStep(awaitScript(), repo.clone, {
      BASE_BRANCH: 'main',
      BASE_FETCH_DIR: repo.fetchDir,
      EVENT_NAME: 'pull_request',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(git(repo.clone, ['rev-parse', 'origin/main'])).toBe(
      repo.baseAtCheckout
    );
    expect(
      git(repo.clone, ['diff', '--name-only', 'origin/main', 'HEAD'])
    ).toBe('feature-work.txt');
  });

  it('leaves origin/<base> at the fetched tip outside pull_request events', () => {
    const repo = racedCheckout();
    const fetched = git(repo.clone, ['rev-parse', 'origin/main']);
    const result = runStep(awaitScript(), repo.clone, {
      BASE_BRANCH: 'main',
      BASE_FETCH_DIR: repo.fetchDir,
      EVENT_NAME: 'merge_group',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(git(repo.clone, ['rev-parse', 'origin/main'])).toBe(fetched);
  });
});
