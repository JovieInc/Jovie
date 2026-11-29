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
  configuredSkills,
  executable,
  WARDEN_VERSION as version,
} from './warden-observation.mjs';
import { parseReviewResult } from './warden-result.mjs';

const ZERO = /^0+$/;
const git = (root, args) => {
  const out = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : null;
};

const merges = (root, base, head) =>
  git(root, ['rev-list', '--merges', `${base}..${head}`]);
const ownCommits = (root, base, head, mainRef) =>
  git(root, ['rev-list', '--no-merges', `${base}..${head}`, `^${mainRef}`]);

/**
 * Picks the base of the push: the old head, else the fork point from main,
 * else the parent. A push that only merges main in has nothing of the agent's
 * to review; a push that mixes merges and new commits is reviewed against the
 * fork point, so main's own changes are never re-reviewed here.
 */
export function reviewRange(root, before, after, mainRef = 'origin/main') {
  if (!after || !git(root, ['rev-parse', '--verify', `${after}^{commit}`]))
    return null;
  const fork = git(root, ['merge-base', mainRef, after]);
  if (
    before &&
    !ZERO.test(before) &&
    before !== after &&
    git(root, ['rev-parse', '--verify', `${before}^{commit}`]) &&
    spawnSync('git', ['merge-base', '--is-ancestor', before, after], {
      cwd: root,
    }).status === 0
  ) {
    if (!merges(root, before, after))
      return { base: before, head: after, from: 'push' };
    if (!ownCommits(root, before, after, mainRef)) return null;
    if (fork && fork !== after)
      return { base: fork, head: after, from: 'main' };
    return null;
  }
  if (before === after) return null;
  if (fork && fork !== after) return { base: fork, head: after, from: 'main' };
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
    '--json',
  ];
  // Same isolated pi model catalog as the local hook.
  const agentDir = mkdtempSync(join(env.RUNNER_TEMP || tmpdir(), 'warden-pi-'));
  copyFileSync(
    join(import.meta.dirname, 'warden-pi-models.json'),
    join(agentDir, 'models.json')
  );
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
  const skills = configuredSkills();
  const proof = result.stdout ? parseReviewResult(result.stdout, skills) : null;
  if (!proof || ![0, 1].includes(result.status)) {
    const why =
      result.error?.code === 'ETIMEDOUT'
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
      reviewModel: model(readFileSync(join(root, 'warden.toml'), 'utf8')),
      proof,
      findings: findingsOf(result.stdout),
    })
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main();
