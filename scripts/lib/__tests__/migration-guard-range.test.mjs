import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const { jobs } =
  /** @type {{ jobs: Record<string, { steps: { id?: string, name?: string, run?: string }[] }> }} */ (
    load(readFileSync(join(repo, '.github/workflows/ci.yml'), 'utf8'))
  );
const scope = jobs['ci-path-changes'].steps.find(
  step => step.id === 'migration-guard-scope'
);
const guard = jobs['drizzle-migration-guard'].steps.find(
  step => step.name === 'Run Migration Guard'
);
if (!scope?.run || !guard?.run) {
  throw new Error('Expected both Migration Guard workflow scripts');
}
const existing = 'apps/web/drizzle/migrations/0080_existing.sql';
const added = 'apps/web/drizzle/migrations/0081_added.sql';
const missing = '1'.repeat(40);

describe('Migration Guard workflow ranges', () => {
  let cwd;
  let base;

  function run(bin, args, env = {}) {
    return spawnSync(bin, args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
  }

  function git(...args) {
    const result = run('git', args);
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  }

  function write(path, contents) {
    const dest = join(cwd, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, contents);
  }

  function commit(message) {
    git('add', '-A', '--', '.', ':!apps/web/scripts/', ':!bin/', ':!output');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  }

  function pin(head) {
    const output = join(cwd, 'output');
    writeFileSync(output, '');
    const result = run('bash', ['-eo', 'pipefail', '-c', scope.run], {
      QUEUE_HEAD_SHA: head,
      GITHUB_OUTPUT: output,
    });
    return { ...result, output: readFileSync(output, 'utf8') };
  }

  function check(event, head, overrides = {}) {
    return run('bash', ['-eo', 'pipefail', '-c', guard.run], {
      GITHUB_EVENT_NAME: event,
      GITHUB_SHA: head,
      PR_BASE_SHA: '',
      PUSH_BASE_SHA: '',
      QUEUE_BASE_SHA: '',
      QUEUE_HEAD_SHA: '',
      GITHUB_EVENT_PATH: '',
      SKIP_MIGRATION_GUARD: '',
      PATH: `${join(cwd, 'bin')}:${process.env.PATH}`,
      ...overrides,
    });
  }

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'migration-guard-range-'));
    git('init', '-q');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'core.hooksPath', '/dev/null');
    git('config', 'user.name', 'Migration Guard fixture');
    git('config', 'user.email', 'migration-guard@example.com');
    write('README.md', 'base\n');
    write(existing, 'SELECT 1;\n');
    base = commit('base');
    git('update-ref', 'refs/remotes/origin/main', base);
    write(
      'apps/web/scripts/validate-migrations.sh',
      '#!/bin/bash\nprintf "validator base=%s\\n" "$BASE_BRANCH"\n'
    );
    write('bin/pnpm', '#!/bin/bash\nexit 0\n');
    expect(run('chmod', ['+x', 'bin/pnpm']).status).toBe(0);
    const guardPath = 'apps/web/scripts/check-migrations.sh';
    copyFileSync(join(repo, guardPath), join(cwd, guardPath));
  });

  afterEach(() => rmSync(cwd, { recursive: true, force: true }));

  it('checks earlier HEADGREEN entries against the pinned main ancestor', () => {
    write(existing, 'SELECT 2;\n');
    const predecessor = commit('queued history edit');
    write('README.md', 'docs-only last entry\n');
    const head = commit('queued docs');
    expect(git('diff', '--name-only', predecessor, head)).toBe('README.md');
    const pinned = pin(head);
    expect(pinned.status, pinned.stderr).toBe(0);
    expect(pinned.output).toBe(`base_sha=${base}\npaths_changed=true\n`);

    git('update-ref', 'refs/remotes/origin/main', predecessor);
    const result = check('merge_group', predecessor, {
      QUEUE_BASE_SHA: /^base_sha=(\w+)/m.exec(pinned.output)[1],
      QUEUE_HEAD_SHA: head,
      SKIP_MIGRATION_GUARD: '1',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Found 1 modified migration file(s)');
  });

  it('checks the PR merge candidate against its event base, not moving main', () => {
    write(added, 'SELECT 2;\n');
    const head = commit('PR migration');
    git('update-ref', 'refs/remotes/origin/main', head);
    const result = check('pull_request', head, { PR_BASE_SHA: base });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('Added: 1 files');
    expect(result.stdout).toContain(`validator base=${base}`);
  });

  it('does not trigger Migration Guard for a docs-only combined head', () => {
    write('README.md', 'docs\n');
    const pinned = pin(commit('docs'));
    expect(pinned.status, pinned.stderr).toBe(0);
    expect(pinned.output).toBe(`base_sha=${base}\npaths_changed=false\n`);
  });

  it('checks all commits in a push rather than HEAD~1', () => {
    git('rm', existing);
    commit('delete history');
    write('README.md', 'last push commit\n');
    const head = commit('docs');
    const result = check('push', head, { PUSH_BASE_SHA: base });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Found 1 deleted migration file(s)');
  });

  it('fails closed on a missing main snapshot, commit, or tree', () => {
    write(added, 'SELECT 2;\n');
    const head = commit('migration');
    git('update-ref', '-d', 'refs/remotes/origin/main');
    const pinned = pin(head);
    expect(pinned.status).not.toBe(0);
    expect(pinned.output).toBe('');

    const absent = check('push', head, { PUSH_BASE_SHA: missing });
    expect(absent.status).toBe(1);
    expect(absent.stderr).toContain('requires available exact commit SHAs');

    const mismatched = check('merge_group', head, {
      QUEUE_BASE_SHA: base,
      QUEUE_HEAD_SHA: base,
    });
    expect(mismatched.status).toBe(1);
    expect(mismatched.stderr).toContain('does not match checkout');

    git('update-ref', 'refs/remotes/origin/main', base);
    const tree = git('rev-parse', `${base}^{tree}`);
    rmSync(join(cwd, '.git/objects', tree.slice(0, 2), tree.slice(2)));
    const unreadableScope = pin(head);
    expect(unreadableScope.status).not.toBe(0);
    expect(unreadableScope.output).toBe('');
    const unreadable = check('push', head, { PUSH_BASE_SHA: base });
    expect(unreadable.status).toBe(1);
    expect(unreadable.stderr).toContain(
      'Could not read exact CI migration diff'
    );
  });
});
