import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');

/** Deterministic regexes for always-on core invariants (pre-generation layer). */
export const CORE_INVARIANT_PATTERNS = [
  {
    id: 'pre-generation-first-draft',
    pattern: /first draft must satisfy/i,
  },
  {
    id: 'every-layer-guardrail',
    pattern: /Never fix a problem with only a guardrail at one layer/,
  },
  {
    id: 'task-essentials-profile',
    pattern: /JOVIE_AGENT_PROFILE/,
  },
  {
    id: 'task-essentials-preflight',
    pattern: /pnpm preflight:changed/,
  },
  {
    id: 'linear-jov-16988',
    pattern: /linear\.app\/jovie\/issue\/JOV-16988/,
  },
];

/**
 * @param {string} text
 * @returns {{ ok: boolean, results: { id: string, ok: boolean }[] }}
 */
export function evaluateFirstAttemptInvariantText(text) {
  const results = CORE_INVARIANT_PATTERNS.map(({ id, pattern }) => ({
    id,
    ok: pattern.test(text),
  }));
  return { ok: results.every(r => r.ok), results };
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

/** @param {string} root @param {string[]} args */
function tryGit(root, args) {
  try {
    return git(root, args);
  } catch {
    return null;
  }
}

/**
 * @param {string} root
 * @param {{ branch?: string, baseRef?: string }} [opts]
 */
export function resolveFirstCommitAgentsMd(
  root,
  { branch, baseRef = 'origin/main' } = {}
) {
  const agentsPath = resolve(root, 'AGENTS.md');
  const fallback = () => ({
    ref: 'worktree',
    text: readFileSync(agentsPath, 'utf8'),
  });
  const head = branch || tryGit(root, ['rev-parse', 'HEAD']);
  if (!head) return fallback();
  let base = tryGit(root, ['merge-base', baseRef, head]);
  if (!base && baseRef === 'origin/main') {
    base = tryGit(root, ['merge-base', 'main', head]);
  }
  if (!base) return fallback();
  const revList = tryGit(root, ['rev-list', '--reverse', `${base}..${head}`]);
  if (!revList) return fallback();
  const first = revList
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)[0];
  if (!first) return fallback();
  const atFirst = tryGit(root, ['show', `${first}:AGENTS.md`]);
  if (!atFirst) return fallback();
  return { ref: first, text: atFirst };
}

/**
 * @param {string} root
 * @param {{ branch?: string, outPath?: string }} [opts]
 */
export function runFirstAttemptInvariants(root = REPO_ROOT, opts = {}) {
  const { ref, text } = resolveFirstCommitAgentsMd(root, {
    branch: opts.branch,
  });
  const evaluation = evaluateFirstAttemptInvariantText(text);
  const payload = {
    ok: evaluation.ok,
    ref,
    branch: opts.branch || process.env.GITHUB_HEAD_REF || null,
    results: evaluation.results,
    recordedAt: new Date().toISOString(),
  };
  const outPath =
    opts.outPath ||
    resolve(root, 'artifacts/metrics/first-attempt-invariants.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
  return { ...payload, outPath };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--stdin')) {
    const evaluation = evaluateFirstAttemptInvariantText(
      readFileSync(0, 'utf8')
    );
    console.log(JSON.stringify(evaluation, null, 2));
    process.exitCode = evaluation.ok ? 0 : 1;
  } else {
    const result = runFirstAttemptInvariants();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  }
}
