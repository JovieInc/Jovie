#!/usr/bin/env node
/**
 * Per-lane admission readout and replay (JOV-17672).
 *
 *   node scripts/lane-admission.mjs readout [--json]
 *       Live per lane: budget, open, queued, landed and pass rate in 24h,
 *       failure streak, repair backlog. Exit 0.
 *   node scripts/lane-admission.mjs replay [--hours 48] [--json]
 *       Fetches the window's PR timelines and merge-group CI runs and replays
 *       the flat open-PR cap against per-lane admission
 *       (scripts/lib/lane-admission-replay.mjs).
 *
 * api-budget: github-app-graphql 40/hr - readout is one lane snapshot (cost 8 per page, at most two pages); a 48h replay is about 25 batched PR reads, run by hand
 * api-budget: github-app-core 15/hr - replay lists merge_group CI runs, at most 12 pages, run by hand
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  laneHealth,
  normalizePr,
  readLaneSnapshot,
  readoutRows,
} from './lib/lane-admission.mjs';
import {
  parseGroupRuns,
  replayAdmission,
} from './lib/lane-admission-replay.mjs';
import { graphqlVia } from './lib/open-pr-cap.mjs';
import { LANE_NAMES } from './lib/pr-lanes.mjs';

const REPOSITORY = 'JovieInc/Jovie';
const API_CLIENT_CLI = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/api-client/cli.ts'
);
const RUN_PAGE_LIMIT = 12;
const PR_BATCH = 15;

const runGh = args => {
  try {
    const stdout = execFileSync(
      process.execPath,
      [API_CLIENT_CLI, 'gh', '--priority', 'report', '--', ...args],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
    );
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: error.status ?? 1,
      stdout: '',
      stderr: String(error.stderr ?? error.message),
    };
  }
};

const iso = ms => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

const pct = n =>
  n === null || n === undefined ? '-' : `${Math.round(n * 100)}%`;

export function formatReadout(rows) {
  const lines = [
    'lane       budget open queued landed24h pass24h streak repair wait',
  ];
  for (const r of rows)
    lines.push(
      [
        r.lane.padEnd(10),
        String(r.budget).padStart(6),
        String(r.open).padStart(4),
        String(r.queued).padStart(6),
        String(r.landed24h).padStart(9),
        `${pct(r.passRate)}/${r.outcomes24h}`.padStart(7),
        `${r.streak}${r.churning ? '!' : ''}`.padStart(6),
        String(r.repairBacklog).padStart(6),
        r.waitMinutes === null ? '   -' : `${r.waitMinutes}m`.padStart(4),
      ].join(' ')
    );
  return lines.join('\n');
}

export function readout({
  graphql = graphqlVia(runGh),
  now = Date.now(),
} = {}) {
  const snapshot = readLaneSnapshot(graphql, { repository: REPOSITORY, now });
  if (!snapshot.prs) throw new Error('lane snapshot unreadable');
  const health = laneHealth(snapshot.prs, { now });
  return { at: iso(now), rows: readoutRows(health, LANE_NAMES) };
}

const PR_FIELDS = `number title state isDraft isInMergeQueue createdAt closedAt mergedAt changedFiles headRefName author{login} labels(first:30){nodes{name}} files(first:100){nodes{path}} commits(last:1){nodes{commit{committedDate}}} timelineItems(last:100,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT,READY_FOR_REVIEW_EVENT,CONVERT_TO_DRAFT_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason} ... on ReadyForReviewEvent{createdAt} ... on ConvertToDraftEvent{createdAt}}}`;

function searchNumbers(graphql, query) {
  const numbers = [];
  let after = null;
  for (let page = 0; page < 10; page += 1) {
    const r = graphql(
      'query($q:String!,$after:String){search(query:$q,type:ISSUE,first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number}}}}',
      { q: query, after }
    ).data.search;
    numbers.push(...r.nodes.map(n => n.number));
    if (!r.pageInfo.hasNextPage) break;
    after = r.pageInfo.endCursor;
  }
  return numbers;
}

/** PR timelines and merge-group runs for [from - 24h, to]. */
export function fetchReplayData({ graphql = graphqlVia(runGh), from, to }) {
  const since = iso(from - 24 * 3_600_000);
  const numbers = new Set([
    ...searchNumbers(graphql, `repo:${REPOSITORY} is:pr is:open`),
    ...searchNumbers(
      graphql,
      `repo:${REPOSITORY} is:pr is:closed closed:>=${since}`
    ),
    ...searchNumbers(graphql, `repo:${REPOSITORY} is:pr created:>=${since}`),
  ]);
  const runs = [];
  for (let page = 1; page <= RUN_PAGE_LIMIT; page += 1) {
    const r = runGh([
      'api',
      `repos/${REPOSITORY}/actions/workflows/ci.yml/runs?event=merge_group&created=>=${iso(from)}&per_page=100&page=${page}`,
    ]);
    if (r.status !== 0)
      throw new Error(`merge_group runs unreadable: ${r.stderr.slice(0, 200)}`);
    const rows = JSON.parse(r.stdout).workflow_runs ?? [];
    runs.push(...rows);
    if (rows.length < 100) break;
  }
  for (const run of runs) {
    const match = /pr-(\d+)-/.exec(run.head_branch ?? '');
    if (match) numbers.add(Number(match[1]));
  }
  const list = [...numbers].sort((a, b) => a - b);
  const [owner, name] = REPOSITORY.split('/');
  const nodes = [];
  for (let i = 0; i < list.length; i += PR_BATCH) {
    const chunk = list.slice(i, i + PR_BATCH);
    const query = `query{repository(owner:"${owner}",name:"${name}"){${chunk.map(n => `p${n}:pullRequest(number:${n}){${PR_FIELDS}}`).join(' ')}}}`;
    nodes.push(
      ...Object.values(graphql(query, {}).data.repository).filter(Boolean)
    );
  }
  return { nodes, runs };
}

export function replay({ nodes, runs, from, to }) {
  const prs = nodes.map(node => normalizePr(node, to));
  const subjects = new Map(
    nodes.map(n => [
      n.number,
      {
        title: n.title ?? '',
        labels: n.labels?.nodes ?? [],
        branch: n.headRefName ?? '',
        author: n.author?.login ?? '',
      },
    ])
  );
  return replayAdmission({
    prs,
    subjects,
    groupRuns: parseGroupRuns(runs),
    from,
    to,
  });
}

const flag = (argv, name, fallback) => {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1];
};

export function main(argv = process.argv.slice(2), log = console.log) {
  const [cmd] = argv;
  const json = argv.includes('--json');
  if (cmd === 'readout') {
    const result = readout();
    log(
      json
        ? JSON.stringify(result)
        : `Lane admission ${result.at}\n${formatReadout(result.rows)}`
    );
    return 0;
  }
  if (cmd === 'replay') {
    const hours = Number(flag(argv, '--hours', '48'));
    if (!Number.isFinite(hours) || hours <= 0 || hours > 168) {
      log('replay: --hours must be between 1 and 168');
      return 2;
    }
    const to = Date.now();
    const from = to - hours * 3_600_000;
    const result = replay({ ...fetchReplayData({ from, to }), from, to });
    log(JSON.stringify(result, null, json ? 0 : 2));
    return 0;
  }
  log('usage: lane-admission.mjs <readout|replay> [--hours N] [--json]');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main();
