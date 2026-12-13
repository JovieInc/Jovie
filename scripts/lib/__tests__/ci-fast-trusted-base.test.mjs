import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ciFastTrustedBaseCandidates,
  resolveCiFastTrustedBase,
} from '../ci-fast-trusted-base.mjs';

/** Merge-group parent (github.event.merge_group.base_sha via TURBO_SCM_BASE). */
const MERGE_GROUP_PARENT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('ci-fast trusted base (SYM-3 / JOV-12617)', () => {
  it('prefers the merge-group parent commit over origin/main during merge_group', () => {
    const env = {
      GITHUB_EVENT_NAME: 'merge_group',
      GITHUB_BASE_REF: 'main',
      TURBO_SCM_BASE: MERGE_GROUP_PARENT,
    };

    expect(ciFastTrustedBaseCandidates(env)).toEqual([MERGE_GROUP_PARENT]);

    const resolved = resolveCiFastTrustedBase({
      env,
      refExists: ref => ref === 'origin/main' || ref === MERGE_GROUP_PARENT,
      mergeBase: ref => ref,
    });
    expect(resolved).toEqual({
      ok: true,
      ref: MERGE_GROUP_PARENT,
      baseRef: MERGE_GROUP_PARENT,
    });
  });

  it('fails closed on merge_group when TURBO_SCM_BASE is set but not a local commit', () => {
    const env = {
      GITHUB_EVENT_NAME: 'merge_group',
      GITHUB_BASE_REF: 'main',
      TURBO_SCM_BASE: MERGE_GROUP_PARENT,
    };

    expect(ciFastTrustedBaseCandidates(env)).toEqual([MERGE_GROUP_PARENT]);
    expect(
      resolveCiFastTrustedBase({
        env,
        // origin/main exists; the preferred parent does not — must not fall back.
        refExists: ref => ref === 'origin/main',
      })
    ).toEqual({
      ok: false,
      ref: null,
      detail: `trusted base is missing (tried ${MERGE_GROUP_PARENT})`,
    });
  });

  it('keeps origin/<base> first for pull_request (PR head vs target branch)', () => {
    const env = {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_BASE_REF: 'main',
      TURBO_SCM_BASE: MERGE_GROUP_PARENT,
    };

    expect(ciFastTrustedBaseCandidates(env)[0]).toBe('origin/main');
    expect(
      resolveCiFastTrustedBase({
        env,
        refExists: ref => ref === 'origin/main' || ref === MERGE_GROUP_PARENT,
        mergeBase: ref => ref,
      })
    ).toEqual({ ok: true, ref: 'origin/main', baseRef: 'origin/main' });
  });

  it('falls back to origin/main on merge_group when TURBO_SCM_BASE is unset', () => {
    const env = {
      GITHUB_EVENT_NAME: 'merge_group',
      GITHUB_BASE_REF: 'main',
    };
    expect(ciFastTrustedBaseCandidates(env)).toEqual(['origin/main']);
    expect(
      resolveCiFastTrustedBase({
        env,
        refExists: ref => ref === 'origin/main',
        mergeBase: ref => ref,
      })
    ).toEqual({ ok: true, ref: 'origin/main', baseRef: 'origin/main' });
  });
});

function gitIn(directory) {
  return (...args) =>
    execFileSync('git', args, {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.com',
      },
    });
}

/** A head forked before a base-side shrink, with origin/main at the tip. */
function forkedBeforeBaseChange() {
  const directory = mkdtempSync(join(tmpdir(), 'ci-fast-base-'));
  const git = gitIn(directory);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(directory, 'registry.json'), '{"identities":["a","b"]}\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  const fork = git('rev-parse', 'HEAD').trim();
  writeFileSync(join(directory, 'registry.json'), '{"identities":["a"]}\n');
  git('commit', '-q', '-am', 'main shrinks the registry');
  git('checkout', '-q', '-b', 'head', fork);
  git('update-ref', 'refs/remotes/origin/main', 'main');
  return { directory, git, fork };
}

/** A head and a base with no common ancestor, as after a shallow or unrelated fetch. */
function unrelatedHistory() {
  const directory = mkdtempSync(join(tmpdir(), 'ci-fast-base-unrelated-'));
  const git = gitIn(directory);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(directory, 'registry.json'), '{"identities":["a"]}\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '--orphan', 'head');
  git('rm', '-q', '-rf', '.');
  writeFileSync(join(directory, 'head.json'), '{}\n');
  git('add', '.');
  git('commit', '-q', '-m', 'unrelated history');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  return { directory, git };
}

// JOVI-40/82/42: the trusted base was the moving tip of main, so a head forked
// before a base-side registry entry read as having grown that registry and the
// sanctioned remedy was merging main into the branch — the merge that restarts
// CI and review for nothing. The base is the head's own merge base.
describe('ci-fast trusted base is the merge base, not the moving tip', () => {
  it('judges a pull_request head against its fork point, not origin/<base>', () => {
    const repo = forkedBeforeBaseChange();

    const resolved = resolveCiFastTrustedBase({
      repoRoot: repo.directory,
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' },
    });

    expect(resolved).toEqual({
      ok: true,
      ref: repo.fork,
      baseRef: 'origin/main',
    });
    expect(repo.git('show', `${resolved.ref}:registry.json`)).toBe(
      '{"identities":["a","b"]}\n'
    );
    expect(repo.git('show', 'origin/main:registry.json')).toBe(
      '{"identities":["a"]}\n'
    );
  });

  it('keeps the named base ref when the history is unresolvable', () => {
    const repo = unrelatedHistory();

    expect(
      resolveCiFastTrustedBase({
        repoRoot: repo.directory,
        env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' },
      })
    ).toEqual({ ok: true, ref: 'origin/main', baseRef: 'origin/main' });
  });
});
