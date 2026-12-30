/**
 * Advisory check: agent PR first commit must not violate core positive invariants.
 * Scans only the oldest commit on base..head (the agent's first push), not follow-ups.
 *
 * RUN_MODE=report (default in CI): always exit 0; violations are measured, not blocking.
 * RUN_MODE=enforce: exit 1 when violations are present (local preflight).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { matchesGlob, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseAddedLines } from '../anti-slop/docs-first.mjs';
import {
  emitMetric as emitConnectorFirstMetric,
  isScannableRelativePath,
  runConnectorFirstScan,
} from './connector-first-check.mjs';

export const SCHEMA = 'jovie-first-attempt-invariants/v1';
export const METRIC_LOG_PREFIX = 'first-attempt-invariants-metric/v1';

const WAIVE_LINE = /first-attempt-ok:\s*\S/u;
const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const defaultRulesPath = resolve(scriptDir, 'first-attempt-invariants.json');

/** @param {string} root @param {string[]} args */
const git = (root, args) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trimEnd();

/**
 * @param {{ base: string, head: string, root?: string }} input
 * @returns {string | null}
 */
export function resolveFirstCommitSha({ base, head, root = process.cwd() }) {
  if (!base || !head || !/^[0-9a-f]{40}$/u.test(head)) return null;
  let list;
  try {
    list = git(root, ['rev-list', '--reverse', `${base}..${head}`]);
  } catch {
    return null;
  }
  if (!list) return null;
  const first = list.split('\n')[0]?.trim();
  return first && /^[0-9a-f]{40}$/u.test(first) ? first : null;
}

/**
 * @param {string} commit
 * @param {string} root
 * @param {(args: string[]) => string} [runGit]
 */
export function diffForCommit(commit, root, runGit = args => git(root, args)) {
  const showPatch = () =>
    runGit([
      'show',
      commit,
      '--format=',
      '--unified=0',
      '--no-color',
      '--no-ext-diff',
    ]);

  try {
    const diff = runGit([
      'diff',
      '--unified=0',
      '--no-color',
      '--no-ext-diff',
      '--diff-filter=AM',
      `${commit}^!`,
    ]);
    if (diff.trim()) return diff;
  } catch {
    // Root commit or missing parent: fall back to show.
  }
  return showPatch();
}

/** @param {string} path @param {string[]} globs */
export function pathMatchesGlobs(path, globs) {
  return globs.some(glob => matchesGlob(path, glob));
}

/**
 * @param {import('node:fs').PathLike} rulesPath
 */
export function loadRules(rulesPath = defaultRulesPath) {
  const parsed = JSON.parse(readFileSync(rulesPath, 'utf8'));
  if (parsed.schema !== SCHEMA) {
    throw new Error(`Expected rules schema ${SCHEMA}, got ${parsed.schema}`);
  }
  return parsed;
}

/**
 * @param {Map<string, { line: number, text: string }[]>} files
 * @param {ReturnType<loadRules>} rules
 */
export function evaluateFirstAttempt(files, rules) {
  /** @type {{ ruleId: string, patternId: string, file: string, line: number, message: string, correction: string }[]} */
  const violations = [];

  for (const rule of rules.rules) {
    const include = rule.fileGlobs ?? [];
    const exclude = rule.fileExcludeGlobs ?? [];

    for (const [file, lines] of files) {
      if (!pathMatchesGlobs(file, include)) continue;
      if (exclude.length && pathMatchesGlobs(file, exclude)) continue;

      const addedText = lines.map(entry => entry.text).join('\n');
      for (const pattern of rule.forbiddenLinePatterns ?? []) {
        const re = new RegExp(pattern.regex, 'u');
        lines.forEach((entry, index) => {
          const prev = lines[index - 1];
          const waived =
            WAIVE_LINE.test(entry.text) ||
            (prev &&
              prev.line === entry.line - 1 &&
              WAIVE_LINE.test(prev.text));
          if (waived) return;
          if (!re.test(entry.text)) return;
          violations.push({
            ruleId: rule.id,
            patternId: pattern.id,
            file,
            line: entry.line,
            message: pattern.message,
            correction: pattern.correction,
          });
        });
      }

      const req = rule.requiredWhenAnyAddedLineMatches;
      if (req?.trigger && lines.length > 0) {
        const trigger = new RegExp(req.trigger, 'u');
        const must = new RegExp(req.mustMatch, 'u');
        const triggered = lines.some(entry => trigger.test(entry.text));
        if (triggered && !must.test(addedText)) {
          violations.push({
            ruleId: rule.id,
            patternId: 'required-when-triggered',
            file,
            line: lines[0].line,
            message: req.message,
            correction: req.correction,
          });
        }
      }
    }
  }

  const correctionTurnHint = violations.length
    ? [
        'Fix the first-commit invariant violations before pushing more commits:',
        ...violations.map(
          v =>
            `- ${v.file}:${v.line} (${v.ruleId}/${v.patternId}): ${v.correction}`
        ),
      ].join('\n')
    : '';

  return {
    schema: SCHEMA,
    ok: violations.length === 0,
    violations,
    correctionTurnHint,
  };
}

/**
 * @param {{ base: string, head: string, root?: string, rulesPath?: string }} input
 */
export function runFirstAttemptCheck(input) {
  const root = input.root ?? process.cwd();
  const rules = loadRules(input.rulesPath);
  const firstCommit = resolveFirstCommitSha({ ...input, root });
  if (!firstCommit) {
    return {
      schema: SCHEMA,
      ok: true,
      violations: [],
      correctionTurnHint: '',
      skipped: 'no_commits_on_branch',
      firstCommit: null,
    };
  }
  const diff = diffForCommit(firstCommit, root);
  const files = parseAddedLines(diff);
  const result = evaluateFirstAttempt(files, rules);
  return { ...result, firstCommit, skipped: null };
}

/**
 * @returns {{ base: string, head: string } | null}
 */
export function resolveRangeFromEnv(root = process.cwd()) {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    const event = JSON.parse(readFileSync(eventPath, 'utf8'));
    const pr = event.pull_request;
    if (pr?.base?.sha && pr?.head?.sha) {
      return { base: pr.base.sha, head: pr.head.sha };
    }
  }
  const base = process.env.GITHUB_BASE_SHA;
  const head = process.env.GITHUB_HEAD_SHA;
  if (base && head && /^[0-9a-f]{40}$/u.test(head)) {
    return { base, head };
  }
  const argvBase = process.argv[2];
  const argvHead = process.argv[3];
  if (argvBase && argvHead && /^[0-9a-f]{40}$/u.test(argvHead)) {
    return { base: argvBase, head: argvHead };
  }
  return null;
}

export function emitMetricLine(result) {
  const payload = {
    schema: METRIC_LOG_PREFIX,
    ok: result.ok,
    violationCount: result.violations.length,
    firstCommit: result.firstCommit ?? null,
    skipped: result.skipped ?? null,
  };
  const line = `${METRIC_LOG_PREFIX} ${JSON.stringify(payload)}`;
  console.log(line);
  return line;
}

export function main(options = {}) {
  const root = options.root ?? process.cwd();
  const range =
    options.base && options.head
      ? { base: options.base, head: options.head }
      : resolveRangeFromEnv(root);
  if (!range) {
    throw new Error(
      'Need pull_request shas (GITHUB_EVENT_PATH or GITHUB_BASE_SHA/GITHUB_HEAD_SHA) or: first-attempt-invariants.mjs <base> <head>'
    );
  }

  const result = runFirstAttemptCheck({
    ...range,
    root,
    rulesPath: options.rulesPath,
  });
  for (const v of result.violations) {
    process.stderr.write(
      `first-attempt ${v.file}:${v.line} ${v.ruleId}/${v.patternId}: ${v.message}\n`
    );
  }
  emitMetricLine(result);
  if (result.firstCommit) {
    const diff = diffForCommit(result.firstCommit, root);
    const added = parseAddedLines(diff);
    const paths = [...added.keys()].filter(isScannableRelativePath);
    if (
      paths.length &&
      existsSync(resolve(root, 'canon/agent-service-connectors.jsonl'))
    ) {
      const cf = runConnectorFirstScan(root, paths);
      emitConnectorFirstMetric(cf.findings);
      for (const line of cf.findings) {
        process.stderr.write(
          `connector-first ${line.file}:${line.line} ${line.class} (${line.service})\n`
        );
      }
    }
  }
  console.log(JSON.stringify(result, null, 2));

  const mode = (process.env.RUN_MODE ?? 'report').toLowerCase();
  if (mode === 'enforce' && !result.ok) process.exitCode = 1;
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    main();
  } catch (error) {
    const mode = (process.env.RUN_MODE ?? 'report').toLowerCase();
    process.stderr.write(
      String(error instanceof Error ? error.message : error)
    );
    process.exitCode = mode === 'enforce' ? 1 : 0;
  }
}
