/** Trusted ci-fast base for JOV-5447. Never falls back to HEAD. */
import { spawnSync } from 'node:child_process';
export function gitRefExists(repoRoot, ref) {
  if (typeof ref !== 'string' || ref.trim() === '') return false;
  const result = spawnSync(
    'git',
    ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return result.status === 0;
}
export function gitShowText(repoRoot, ref, relativePath) {
  const result = spawnSync('git', ['show', `${ref}:${relativePath}`], {
    maxBuffer: 256 * 1024 * 1024,
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) return null;
  return result.stdout;
}

/**
 * Judge a head against the base it actually inherited. On a `pull_request`,
 * `origin/<base>` is the moving tip of main, so registry growth that landed on
 * the base after the fork reads as growth on the head: any branch cut before a
 * base-side transition failed a contract it never touched, and the sanctioned
 * remedy was merging main into the branch, which restarts CI and review for
 * nothing (JOVI-40/82/42, 2026-12-10: three lanes red on main's own
 * source-identity-allowlist entry). A registry the head really grows is still
 * absent at its merge base, so shrink-only is unchanged. A checkout with no
 * shared ancestry (shallow fetch) keeps the named ref, the pre-merge-base
 * behaviour, so a genuinely broken base still fails loudly.
 */
export function resolveMergeBaseCommit(repoRoot, ref) {
  const result = spawnSync('git', ['merge-base', 'HEAD', ref], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) return ref;
  return result.stdout.trim() || ref;
}

/** Candidate refs in ci-fast source-context order. Never includes HEAD. */
export function ciFastTrustedBaseCandidates(env = process.env) {
  const event = env.GITHUB_EVENT_NAME || '';
  const namedBase = env.GITHUB_BASE_REF || 'main';
  const originBase = `origin/${namedBase}`;
  const turbo = env.TURBO_SCM_BASE;
  /** @type {string[]} */
  const candidates = [];
  const push = value => {
    if (
      typeof value === 'string' &&
      value.trim() &&
      !candidates.includes(value)
    ) {
      candidates.push(value);
    }
  };

  if (event === 'merge_group') {
    // Prefer the merge-group parent (TURBO_SCM_BASE = merge_group.base_sha).
    // origin/main would attribute earlier queue entries' registry growth to
    // later ones (SYM-3 / JOV-12617). When the parent SHA is set, never list
    // origin/<base> as a silent fallback — a missing local commit must fail
    // closed. Fall back to origin/<base> only when TURBO_SCM_BASE is unset.
    if (typeof turbo === 'string' && turbo.trim()) {
      push(turbo);
    } else {
      push(originBase);
    }
  } else if (event === 'pull_request') {
    push(originBase);
    push(turbo);
  } else {
    push(turbo);
    push(originBase);
  }
  return candidates;
}

/**
 * @param {{
 *   repoRoot?: string,
 *   env?: NodeJS.ProcessEnv,
 *   refExists?: (ref: string) => boolean,
 *   mergeBase?: (ref: string) => string,
 * }} [options]
 * @returns {{ ok: true, ref: string, baseRef: string } | { ok: false, ref: null, detail: string }}
 */
export function resolveCiFastTrustedBase(options = {}) {
  const env = options.env ?? process.env;
  const repoRoot = options.repoRoot ?? process.cwd();
  const candidates = ciFastTrustedBaseCandidates(env);
  const refExists = options.refExists ?? (ref => gitRefExists(repoRoot, ref));
  const mergeBase =
    options.mergeBase ?? (ref => resolveMergeBaseCommit(repoRoot, ref));

  if (candidates.length === 0) {
    return {
      ok: false,
      ref: null,
      detail:
        'trusted base is missing: ci-fast source context has no GITHUB_BASE_REF or TURBO_SCM_BASE',
    };
  }

  for (const ref of candidates) {
    if (refExists(ref)) {
      return { ok: true, ref: mergeBase(ref), baseRef: ref };
    }
  }

  return {
    ok: false,
    ref: null,
    detail: `trusted base is missing (tried ${candidates.join(', ')})`,
  };
}
