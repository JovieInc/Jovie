#!/usr/bin/env node
// Advisory Warden review of a cloud agent's push, run by
// .github/workflows/agent-commit-review.yml. It reviews only the commits the
// push added, writes findings to the job summary and as inline annotations,
// and always exits 0, so it can never block a PR from going ready or merging.
// A missing credential or a broken run is reported loudly in the same places.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gatewayCredential, workRoot } from './warden-credentials.mjs';
import {
  executable,
  WARDEN_VERSION as version,
} from './warden-observation.mjs';
import { parseReviewResult } from './warden-result.mjs';
import { parseNumstat, triage } from './warden-triage.mjs';

const ZERO = /^0+$/;
const git = (root, args) => {
  const out = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : null;
};

const verified = (root, ref) =>
  ref &&
  !ZERO.test(ref) &&
  git(root, ['rev-parse', '--verify', `${ref}^{commit}`]);
const ancestor = (root, older, newer) =>
  spawnSync('git', ['merge-base', '--is-ancestor', older, newer], { cwd: root })
    .status === 0;

/**
 * Picks what to review: only the commits the push added. Commits already on
 * main (a merge from main, a fast-forward, a rebase) are never re-reviewed:
 * a push made only of them is skipped, and a push that mixes them with new
 * work is reviewed from the fork point. A branch whose head is already on
 * main is skipped. The parent commit is the last resort, used only when main
 * is unknown.
 */
export function reviewRange(root, before, after, mainRef = 'origin/main') {
  if (!verified(root, after)) return null;
  const main = verified(root, mainRef) ? mainRef : null;
  if (main && ancestor(root, after, main)) return null;
  const fork = main ? git(root, ['merge-base', main, after]) : null;
  const pushBase =
    before !== after && verified(root, before) && ancestor(root, before, after)
      ? before
      : null;
  if (pushBase) {
    if (!main) return { base: pushBase, head: after, from: 'push' };
    const own = git(root, [
      'rev-list',
      '--no-merges',
      `${pushBase}..${after}`,
      `^${main}`,
    ]);
    if (own === '') return null;
    const all = git(root, ['rev-list', `${pushBase}..${after}`]);
    const notMain = git(root, [
      'rev-list',
      `${pushBase}..${after}`,
      `^${main}`,
    ]);
    if (all !== null && all === notMain)
      return { base: pushBase, head: after, from: 'push' };
    if (fork) return { base: fork, head: after, from: 'main' };
    return { base: pushBase, head: after, from: 'push' };
  }
  if (before === after && before) return null;
  if (fork) return { base: fork, head: after, from: 'main' };
  if (main) return null;
  const parent = git(root, ['rev-parse', '--verify', `${after}~1^{commit}`]);
  return parent ? { base: parent, head: after, from: 'parent' } : null;
}

const model = toml =>
  toml.match(/^\s*\[defaults\.agent\][^[]*?model\s*=\s*"([^"]+)"/m)?.[1] ??
  'unknown';
const clean = text =>
  String(text)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 500);
const escapeProperty = text =>
  String(text)
    .replace(/%/g, '%25')
    .replace(/[\r\n]/g, ' ')
    .replace(/[:,]/g, ' ');
const escapeMessage = text =>
  String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** Findings from a validated Warden JSONL run, newest shape first. */
export function findingsOf(output) {
  return output
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
    .filter(record => Array.isArray(record.findings))
    .flatMap(record =>
      record.findings.map(item => ({ ...item, skill: record.skill }))
    );
}

/**
 * @param {{ range?: { base: string, head: string, from: string }, reviewModel?: string,
 *   proof?: { findingCount: number, complete: boolean, runtimeReportedCostUsd?: number | null },
 *   findings?: any[], problem?: string, skipped?: string }} input
 */
export function report({
  range,
  reviewModel,
  proof,
  findings,
  problem,
  skipped,
}) {
  const lines = ['### Warden review (advisory)', ''];
  const annotations = [];
  if (skipped) {
    lines.push(`Nothing to review: ${skipped}`, '');
    return { summary: lines.join('\n'), annotations };
  }
  if (problem) {
    lines.push(`Review unavailable: ${problem}`, '');
    annotations.push(
      `::error title=Warden review unavailable::${escapeMessage(problem)}`
    );
    return { summary: lines.join('\n'), annotations };
  }
  lines.push(
    `- **Model:** \`${reviewModel}\``,
    `- **Commits:** \`${range.base.slice(0, 12)}..${range.head.slice(0, 12)}\` (${range.from === 'push' ? 'new in this push' : range.from === 'main' ? 'since the branch left main' : 'the head commit'})`,
    `- **Findings:** ${proof.findingCount}`,
    ...(proof.runtimeReportedCostUsd === null ||
    proof.runtimeReportedCostUsd === undefined
      ? []
      : [`- **Cost:** about $${proof.runtimeReportedCostUsd.toFixed(4)}`]),
    ''
  );
  if (findings.length) {
    lines.push('| Severity | Where | Finding |', '|---|---|---|');
    for (const item of findings) {
      const where = item.location
        ? `\`${item.location.path}:${item.location.startLine}\``
        : 'n/a';
      lines.push(
        `| ${item.severity} | ${where} | ${clean(item.title).replace(/\|/g, '\\|')} |`
      );
      const at = item.location
        ? ` file=${escapeProperty(item.location.path)},line=${item.location.startLine}`
        : '';
      annotations.push(
        `::warning${at},title=${escapeProperty(`Warden ${item.severity} - ${clean(item.title)}`)}::${escapeMessage(clean(item.description))}`
      );
    }
    lines.push('');
  }
  if (!proof.complete)
    lines.push(
      'Some review chunks did not finish, so this list may be partial.',
      ''
    );
  return { summary: lines.join('\n'), annotations };
}

function publish(env, { summary, annotations }) {
  for (const line of annotations) console.log(line);
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

const skillsOf = toml =>
  [...toml.matchAll(/\[\[skills\]\]\s*\nname\s*=\s*"([^"]+)"/g)].map(m => m[1]);
const GENERATED =
  /(\.gen\.|(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock)$)/;

/**
 * Keeps CI review inside the prepaid Token Pass credit: the free triage
 * skips low-risk diffs, an oversized diff is left to the author's local
 * review, and a daily run ceiling stops reviews once the day's share is used.
 */
export function budgetCheck(root, range, env) {
  const numstat = git(root, [
    'diff',
    '--numstat',
    `${range.base}...${range.head}`,
  ]);
  if (numstat === null)
    return { review: true, reason: 'diff stats unavailable' };
  const files = parseNumstat(numstat);
  const first = triage(files);
  if (!first.review)
    return { review: false, reason: `free triage: ${first.reason}` };
  const lines = files
    .filter(file => !GENERATED.test(file.path))
    .reduce((sum, file) => sum + (file.added ?? 0) + (file.deleted ?? 0), 0);
  const maxLines = Number(env.WARDEN_CI_MAX_LINES || 400);
  if (lines > maxLines)
    return {
      review: false,
      reason: `${lines} changed lines is over the ${maxLines}-line limit that keeps CI review inside the Token Pass credit`,
    };
  const ceiling = Number(env.WARDEN_CI_DAILY_RUNS || 25);
  const today = env.WARDEN_CI_RUNS_TODAY;
  if (!/^\d+$/.test(today ?? ''))
    return {
      review: false,
      reason:
        "today's run count could not be read, so the daily Token Pass ceiling can't be checked",
    };
  if (Number(today) > ceiling)
    return {
      review: false,
      reason: `today's ${ceiling}-run ceiling for the Token Pass credit is used (${today} runs so far)`,
    };
  return { review: true, reason: first.reason };
}

export function main(env = process.env) {
  const root = workRoot();
  const range = reviewRange(root, env.WARDEN_CI_BEFORE, env.WARDEN_CI_AFTER);
  if (!range) {
    publish(
      env,
      report({
        skipped:
          'this push adds no new commits of its own (none, or only merges from main).',
      })
    );
    return 0;
  }
  const budget = budgetCheck(root, range, env);
  if (!budget.review) {
    publish(env, report({ skipped: budget.reason }));
    return 0;
  }
  // The pushed branch can't change what reviews it: the workflow passes main's
  // warden.toml, so model and skills come from main.
  const configPath = env.WARDEN_CI_CONFIG || join(root, 'warden.toml');
  const toml = readFileSync(configPath, 'utf8');
  const gateway = gatewayCredential(
    { ...env, WARDEN_VERCEL_REFRESH: 'off' },
    root
  );
  if (!gateway.token) {
    publish(
      env,
      report({
        problem: `no Token Pass credential${gateway.expired ? ' (the Vercel OIDC token has expired)' : ''}; the job's Vercel sign-in step did not produce one.`,
      })
    );
    return 0;
  }
  const cli = executable('warden');
  const args = [
    ...(cli
      ? []
      : [
          'exec',
          '--yes',
          `--package=@sentry/warden@${version}`,
          '--',
          'warden',
        ]),
    `${range.base}..${range.head}`,
    '--config-path',
    configPath,
    '--json',
  ];
  // Same isolated pi model catalog as the local hook.
  const agentDir = mkdtempSync(join(env.RUNNER_TEMP || tmpdir(), 'warden-pi-'));
  copyFileSync(
    join(import.meta.dirname, 'warden-pi-models.json'),
    join(agentDir, 'models.json')
  );
  /** @type {NodeJS.ProcessEnv} */
  const childEnv = {
    ...env,
    AI_GATEWAY_API_KEY: gateway.token,
    PI_CODING_AGENT_DIR: agentDir,
  };
  delete childEnv.VERCEL_TOKEN;
  delete childEnv.VERCEL_OIDC_TOKEN;
  const result = spawnSync(cli || 'npm', args, {
    cwd: root,
    env: childEnv,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: Number(env.WARDEN_CI_TIMEOUT_SECONDS || 720) * 1000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const skills = skillsOf(toml);
  const proof = result.stdout ? parseReviewResult(result.stdout, skills) : null;
  if (!proof || ![0, 1].includes(result.status)) {
    const why =
      /** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code ===
      'ETIMEDOUT'
        ? 'the review timed out'
        : `Warden exited ${result.status ?? result.signal} without a complete result`;
    const tail = clean((result.stderr || '').split('\n').slice(-5).join(' '));
    publish(env, report({ problem: `${why}${tail ? `: ${tail}` : ''}` }));
    return 0;
  }
  publish(
    env,
    report({
      range,
      reviewModel: model(toml),
      proof,
      findings: findingsOf(result.stdout),
    })
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main();
