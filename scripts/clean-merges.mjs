#!/usr/bin/env node
// api-budget: github-actions-token 280/hr - on-merge classify: GraphQL batches plus up to two comments pages per merge in the 7d report window (priority merge)
// api-budget: github-app-core 280/hr - shipping-slo daily classify uses the same REST reads on the App token
// api-budget: github-app-graphql 12/hr - one GraphQL batch per 50 PRs in the 7d report window
/**
 * Record verified clean-merge verdicts and emit merges/hour plus clean
 * merges/hour for 24h and 7d.
 *
 *   node scripts/clean-merges.mjs report [--ref HEAD] [--now ISO] [--write-latest]
 *   node scripts/clean-merges.mjs report --comments comments.json
 *
 * Git history supplies merges, reverts, and 72h fix-forwards. Post-merge
 * review comments come from --comments or, when GH_TOKEN is set, from the
 * GitHub API for every merge in the 7d reporting window. Failed comment
 * fetches are unverified with reason comments-fetch-failed, not missing review.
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
  REPORT_WINDOW_HOURS,
} from './lib/clean-merges.mjs';
import { isFixForwardCandidate } from './lib/clean-merges-fix-forward.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../..');

/** @param {string} iso */
export function parseReportNowMs(iso = '') {
  const value = iso.trim() || new Date().toISOString();
  const nowMs = Date.parse(value);
  if (Number.isNaN(nowMs)) {
    throw new Error(`invalid --now timestamp: ${value}`);
  }
  const wall = Date.now();
  if (nowMs > wall + 60_000) {
    throw new Error(
      `--now ${value} is in the future (wall ${new Date(wall).toISOString()}); refuse future report times`
    );
  }
  return nowMs;
}
const COMMENT_CACHE_PATH = resolve(
  root,
  'docs/metrics/.clean-merge-comments-cache.json'
);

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
        mergeBody: body,
        body,
        prBody: '',
        prBodyFetchStatus: 'not_attempted',
        mergedAt: new Date(Number(ts) * 1000).toISOString(),
        builderFamily: parseBuilderFamily(body),
        comments: [],
        commentsFetchStatus: 'not_attempted',
      };
    })
    .filter(Boolean);
}

/**
 * Merges in the 7d sliding report window that need PR metadata and comments.
 * @param {ReturnType<typeof readMerges>} merges
 * @param {number} nowMs
 */
export function mergesNeedingCommentFetch(merges, nowMs) {
  const windowMs = REPORT_WINDOW_HOURS * 3600 * 1000;
  return merges.filter(row => nowMs - row.ts * 1000 <= windowMs);
}

function readCommentCache() {
  if (!existsSync(COMMENT_CACHE_PATH)) return new Map();
  try {
    const parsed = JSON.parse(readFileSync(COMMENT_CACHE_PATH, 'utf8'));
    const entries = parsed?.entries ?? parsed;
    return new Map(
      Object.entries(entries).map(([pr, value]) => [Number(pr), value])
    );
  } catch {
    return new Map();
  }
}

function writeCommentCache(map) {
  const entries = Object.fromEntries(
    [...map.entries()].map(([pr, value]) => [String(pr), value])
  );
  writeFileSync(
    COMMENT_CACHE_PATH,
    `${JSON.stringify({ updatedAt: new Date().toISOString(), entries }, null, 2)}\n`
  );
}

/**
 * @param {ReturnType<typeof readMerges>} merges
 * @param {number} nowMs
 * @param {{ github?: import('../packages/api-client/github.ts').GitHubClient, repo?: string, useCache?: boolean }} [options]
 */
/**
 * Load GitHub PR bodies for fix/revert candidates (full git window), required
 * for official fix-forward scoring.
 *
 * @param {ReturnType<typeof readMerges>} merges
 * @param {{ github?: import('../packages/api-client/github.ts').GitHubClient, repo?: string }} [options]
 */
export async function loadGithubPrBodies(merges, options = {}) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const repo =
    options.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  if (!token) return merges;
  const github = options.github ?? createGitHubClient({ token });
  const [owner, name] = repo.split('/');
  const targets = merges.filter(
    row => isFixForwardCandidate(row) && row.prBodyFetchStatus !== 'ok'
  );
  const fetchOpts = {
    priority:
      /** @type {import('../packages/api-client/contract.ts').PriorityName} */ (
        'merge'
      ),
    cacheTtlMs: 300_000,
  };
  const prNumbers = targets.map(row => String(row.pr));
  for (let i = 0; i < prNumbers.length; i += 50) {
    const chunk = prNumbers.slice(i, i + 50);
    let prs;
    try {
      prs = await github.batch(
        chunk,
        pullRequestField(owner, name, 'number body'),
        fetchOpts
      );
    } catch {
      for (const row of targets.slice(i, i + 50)) {
        row.prBodyFetchStatus = 'failed';
      }
      continue;
    }
    for (const row of targets.slice(i, i + 50)) {
      const pr = prs.get(String(row.pr));
      if (pr) {
        row.prBody = pr.body ?? '';
        row.prBodyFetchStatus = 'ok';
        row.body = `${row.mergeBody}\n${row.prBody}`.trim();
        row.builderFamily = parseBuilderFamily(row.prBody) || row.builderFamily;
      } else {
        row.prBodyFetchStatus = 'failed';
      }
    }
  }
  return merges;
}

export async function loadGithubComments(merges, nowMs, options = {}) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const repo =
    options.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  if (!token) return merges;
  const github = options.github ?? createGitHubClient({ token });
  const [owner, name] = repo.split('/');
  const targets = mergesNeedingCommentFetch(merges, nowMs);
  /** Critical priority: mature merges need comments after the 72h gate. */
  const fetchOpts = { priority: 'merge', cacheTtlMs: 300_000 };
  const cache = options.useCache === false ? new Map() : readCommentCache();
  let cacheDirty = false;

  const prNumbers = targets.map(row => String(row.pr));
  for (let i = 0; i < prNumbers.length; i += 50) {
    const chunk = prNumbers.slice(i, i + 50);
    const prs = await github.batch(
      chunk,
      pullRequestField(owner, name, 'number body mergedAt mergeCommit { oid }'),
      fetchOpts
    );
    for (const row of targets.slice(i, i + 50)) {
      const pr = prs.get(String(row.pr));
      if (pr) {
        row.prBody = pr.body ?? '';
        row.prBodyFetchStatus = 'ok';
        row.body = `${row.mergeBody}\n${row.prBody}`.trim();
        row.builderFamily = parseBuilderFamily(row.prBody) || row.builderFamily;
        if (pr.mergeCommit?.oid) row.sha = pr.mergeCommit.oid;
        if (pr.mergedAt) row.mergedAt = pr.mergedAt;
      }
    }
  }

  for (const row of targets) {
    const cached = cache.get(row.pr);
    if (cached?.comments) {
      row.comments = cached.comments;
      row.commentsFetchStatus = 'ok';
      continue;
    }
    try {
      /** @type {{ body?: string, created_at?: string, user?: { login?: string } }[]} */
      const comments = await github.paginate(
        `repos/${repo}/issues/${row.pr}/comments?per_page=100`,
        { ...fetchOpts, maxPages: 2 }
      );
      row.comments = comments.map(comment => ({
        body: comment.body,
        createdAt: comment.created_at,
        user: comment.user?.login ?? '',
      }));
      row.commentsFetchStatus = 'ok';
      cache.set(row.pr, {
        fetchedAt: new Date().toISOString(),
        comments: row.comments,
      });
      cacheDirty = true;
    } catch {
      row.comments = [];
      row.commentsFetchStatus = 'failed';
    }
  }
  if (cacheDirty && options.useCache !== false) {
    writeCommentCache(cache);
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
  const nowMs = parseReportNowMs(arg('--now', ''));
  const merges = readMerges({ ref: arg('--ref', 'HEAD') });
  const fixture = loadCommentFixture(arg('--comments', ''));
  if (fixture) {
    for (const row of merges) {
      const extra = fixture[String(row.pr)] ?? fixture[row.pr];
      if (!extra) continue;
      row.comments = extra.comments ?? extra;
      row.commentsFetchStatus = 'ok';
      if (extra.body) row.body = extra.body;
      if (extra.builderFamily) row.builderFamily = extra.builderFamily;
    }
  } else {
    await loadGithubPrBodies(merges);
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
