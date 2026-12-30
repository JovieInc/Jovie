#!/usr/bin/env node
// api-budget: github-actions-token 280/hr - on-merge classify: GraphQL batches plus one comments page per merge in the open 72h window
// api-budget: github-app-core 280/hr - shipping-slo daily classify uses the same REST reads on the App token
// api-budget: github-app-graphql 12/hr - one GraphQL batch per 50 PRs in the 72h review window
/**
 * Record verified clean-merge verdicts and emit merges/hour plus clean
 * merges/hour for 24h and 7d.
 *
 *   node scripts/clean-merges.mjs report [--ref HEAD] [--now ISO] [--write-latest]
 *   node scripts/clean-merges.mjs report --comments comments.json
 *
 * Git history supplies merges, reverts, and 72h fix-forwards. Post-merge
 * review comments come from --comments or, when GH_TOKEN is set, from the
 * GitHub API for PRs in the 7d window. Missing reviews stay unverified.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createGitHubClient,
  pullRequestField,
} from '../packages/api-client/github.ts';
import {
  buildReport,
  parseBuilderFamily,
  prNumberFromSubject,
} from './lib/clean-merges.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../..');

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

function git(args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function readMerges({ ref = 'HEAD', sinceDays = 10 } = {}) {
  const raw = git([
    'log',
    `--since=${sinceDays} days ago`,
    '--pretty=format:%H%x1f%ct%x1f%s%x1f%b%x1e',
    ref,
  ]);
  return raw
    .split('\x1e')
    .map(record => record.trim())
    .filter(Boolean)
    .map(record => {
      const [sha, ts, subject, body = ''] = record.split('\x1f');
      const pr = prNumberFromSubject(subject);
      if (!pr) return null;
      return {
        pr,
        sha,
        ts: Number(ts),
        subject,
        body,
        mergedAt: new Date(Number(ts) * 1000).toISOString(),
        builderFamily: parseBuilderFamily(body),
        comments: [],
      };
    })
    .filter(Boolean);
}

async function loadGithubComments(merges, nowMs) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY || 'JovieInc/Jovie';
  if (!token) return merges;
  const github = createGitHubClient({ token });
  const [owner, name] = repo.split('/');
  const cutoff = nowMs - 72 * 3600 * 1000;
  const recent = merges.filter(row => row.ts * 1000 >= cutoff);
  /** @type {{ priority: 'report', cacheTtlMs: number }} */
  const reportOpts = { priority: 'report', cacheTtlMs: 60_000 };
  /** @type {Map<string, { body?: string, mergedAt?: string, mergeCommit?: { oid?: string } } | null>} */
  const prs = await github.batch(
    recent.map(row => String(row.pr)),
    pullRequestField(owner, name, 'number body mergedAt mergeCommit { oid }'),
    reportOpts
  );
  for (const row of recent) {
    const pr = prs.get(String(row.pr));
    if (pr) {
      row.body = `${row.body}\n${pr.body ?? ''}`;
      row.builderFamily =
        parseBuilderFamily(pr.body ?? '') || row.builderFamily;
      if (pr.mergeCommit?.oid) row.sha = pr.mergeCommit.oid;
      if (pr.mergedAt) row.mergedAt = pr.mergedAt;
    }
    try {
      /** @type {{ body?: string, created_at?: string, user?: { login?: string } }[]} */
      const comments = await github.paginate(
        `repos/${repo}/issues/${row.pr}/comments?per_page=100`,
        { ...reportOpts, maxPages: 2 }
      );
      row.comments = comments.map(comment => ({
        body: comment.body,
        createdAt: comment.created_at,
        user: comment.user?.login ?? '',
      }));
    } catch {
      row.comments = [];
    }
  }
  return merges;
}

function loadCommentFixture(path) {
  if (!path || !existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

async function main() {
  const command = process.argv[2] ?? 'report';
  if (command !== 'report') {
    throw new Error(
      'usage: clean-merges.mjs report [--ref HEAD] [--now ISO] [--comments file] [--write-latest]'
    );
  }
  const nowMs = Date.parse(arg('--now', new Date().toISOString()));
  const merges = readMerges({ ref: arg('--ref', 'HEAD') });
  const fixture = loadCommentFixture(arg('--comments', ''));
  if (fixture) {
    for (const row of merges) {
      const extra = fixture[String(row.pr)] ?? fixture[row.pr];
      if (!extra) continue;
      row.comments = extra.comments ?? extra;
      if (extra.body) row.body = extra.body;
      if (extra.builderFamily) row.builderFamily = extra.builderFamily;
    }
  } else {
    await loadGithubComments(merges, nowMs);
  }
  const report = buildReport({ merges, nowMs });
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (process.argv.includes('--write-latest')) {
    writeFileSync(resolve(root, 'docs/metrics/clean-merges-latest.json'), text);
  }
  process.stdout.write(text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
