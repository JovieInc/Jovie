#!/usr/bin/env node
// Inbox coverage (JOV-17585), deterministic and replayable.
//
//   node scripts/inbox-coverage.mjs sql --end <iso> [--days 7] [--observed-at <iso>]
//   node scripts/inbox-coverage.mjs collect --end <iso> [--days 7] [--db-export <file>] --out <snapshot.json>
//   node scripts/inbox-coverage.mjs compute --input <snapshot.json> [--out <report.json>]
//
// collect is read-only everywhere. Linear uses LINEAR_API_KEY, CI uses the gh
// CLI's token, and the Summer cards and inbox items come from one read
// statement through scripts/db/prod-read.mjs's read-only psql guard
// (DATABASE_URL), or from --db-export: the JSON that same statement returned
// through another read-only channel. The run stops if the inbox can't be read;
// any other source it cannot read is written as unmeasured with the reason,
// never as zero. compute only reads the snapshot.
//
// api-budget: github-user-core 20/hr - manual or one captain run an hour: per CI repo one environments read and one runs read, plus one deployments read per reviewer-protected environment
// api-budget: linear-requests 5/hr - manual or one captain run an hour: one issues page per 50 needs-Tim issues updated in the window
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGh } from '../packages/api-client/gh.ts';
import { createLinearClient } from '../packages/api-client/linear.ts';
import { buildPsqlArgs, READ_ONLY_PGOPTIONS } from './db/prod-read.mjs';
import {
  APPEARANCE_BUDGET_SECONDS,
  computeInboxCoverage,
  coverageWindow,
  fromDatabaseExport,
  INBOX_COVERAGE_INPUT_SCHEMA,
  inboxCoverageExportSql,
  LINEAR_NEEDS_TIM_LABELS,
  linearNeedsTimRequest,
  WINDOW_DAYS,
} from './lib/inbox-coverage.mjs';

export const CI_REPOS = [
  'jovieinc/Jovie',
  'jovieinc/ci',
  'jovieinc/Ops',
  'jovieinc/LogYourBody',
  'jovieinc/summer-config',
  'jovieinc/symphony',
  'jovieinc/symphony-control',
  'jovieinc/gbrain',
];

export const CAPY_UNMEASURED = {
  status: 'unmeasured',
  reason:
    'The current Capy question has no original opening time or closed-question history.',
  missing:
    'A complete timestamped ask export; a thread-read credential alone is insufficient.',
};

export const CLAUDE_UNMEASURED = {
  status: 'unmeasured',
  reason:
    'Linear mirrors alone cannot establish the number of Claude Duet questions.',
  missing: 'A complete timestamped Claude Duet ask export.',
};

function exportedQuestions(source, fallback) {
  if (source?.status !== 'measured' || !Array.isArray(source.requests))
    return fallback;
  const seen = new Set();
  const requests = [];
  for (const { sourceRef, createdAt, resolvedAt } of source.requests) {
    if (
      typeof sourceRef !== 'string' ||
      !/^[\w:.-]{1,200}$/u.test(sourceRef) ||
      seen.has(sourceRef) ||
      !Number.isFinite(Date.parse(createdAt)) ||
      (resolvedAt != null && !Number.isFinite(Date.parse(resolvedAt)))
    )
      throw new Error('Invalid or duplicate question in source export');
    seen.add(sourceRef);
    requests.push({ sourceRef, createdAt, resolvedAt: resolvedAt ?? null });
  }
  return { status: 'measured', requests };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    flags[flag.slice(2)] = rest[i + 1];
    i += 1;
  }
  return { command, flags };
}

const LINEAR_QUERY = `query InboxCoverageNeedsTim($after: String, $since: DateTimeOrDuration!, $labels: [String!]!) {
  issues(first: 50, after: $after, includeArchived: true, filter: { labels: { name: { in: $labels } }, updatedAt: { gte: $since } }) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id identifier description createdAt completedAt canceledAt
      labels { nodes { name } }
      history(first: 100) { nodes { createdAt addedLabels { name } } }
    }
  }
}`;

/**
 * @param {{
 *   start: string,
 *   apiKey?: string,
 *   linear?: { graphql: (...args: any[]) => Promise<any> } | null,
 * }} options
 */
export async function collectLinear({
  start,
  apiKey = process.env.LINEAR_API_KEY,
  linear = apiKey
    ? createLinearClient({
        identity: apiKey,
        authorization: () => apiKey,
        legacyStateRoot: null,
      })
    : null,
}) {
  if (!linear)
    return {
      status: 'unmeasured',
      reason: 'LINEAR_API_KEY is not set',
      missing: 'LINEAR_API_KEY (exists in Doppler jovie-web/dev)',
    };
  const requests = [];
  let after = null;
  for (let page = 0; page < 40; page += 1) {
    let issues;
    try {
      ({ issues } = await linear.graphql(
        LINEAR_QUERY,
        { after, since: start, labels: LINEAR_NEEDS_TIM_LABELS },
        { priority: 'report' }
      ));
    } catch (error) {
      return {
        status: 'unmeasured',
        reason: `Linear read failed: ${error.message}`,
        missing: null,
      };
    }
    for (const issue of issues.nodes) {
      const request = linearNeedsTimRequest(issue);
      if (request) requests.push(request);
    }
    if (!issues.pageInfo.hasNextPage) {
      return {
        status: 'measured',
        labels: LINEAR_NEEDS_TIM_LABELS,
        note: 'An issue counts from the first time it gained a needs-Tim label; an issue whose label was later removed is not seen.',
        requests: requests.sort(
          (a, b) =>
            a.createdAt.localeCompare(b.createdAt) ||
            a.sourceRef.localeCompare(b.sourceRef)
        ),
      };
    }
    after = issues.pageInfo.endCursor;
  }
  return {
    status: 'unmeasured',
    reason: 'Linear pagination exceeded 40 pages',
    missing: null,
  };
}

async function ghJson(path) {
  const result = await runGh(['api', path], { priority: 'report' });
  if (result.code !== 0)
    throw new Error(`GitHub read ${path} failed: ${result.stderr.trim()}`);
  return JSON.parse(result.stdout);
}

export async function collectCi({ start, end, repos = CI_REPOS, gh = ghJson }) {
  const requests = [];
  try {
    for (const repo of repos) {
      const environments =
        (await gh(`repos/${repo}/environments?per_page=100`)).environments ??
        [];
      const gated = environments.filter(env =>
        (env.protection_rules ?? []).some(
          rule => rule.type === 'required_reviewers'
        )
      );
      for (const env of gated) {
        const deployments = await gh(
          `repos/${repo}/deployments?environment=${encodeURIComponent(env.name)}&per_page=100`
        );
        for (const deployment of deployments)
          if (deployment.created_at >= start && deployment.created_at < end)
            requests.push({
              sourceRef: `${repo}#deployment:${deployment.id}`,
              createdAt: new Date(deployment.created_at).toISOString(),
              resolvedAt: null,
            });
      }
      const runs = await gh(
        `repos/${repo}/actions/runs?status=action_required&created=${encodeURIComponent(`${start}..${end}`)}&per_page=100`
      );
      for (const run of runs.workflow_runs ?? [])
        requests.push({
          sourceRef: `${repo}#run:${run.id}`,
          createdAt: new Date(run.created_at).toISOString(),
          resolvedAt: null,
        });
    }
  } catch (error) {
    return {
      status: 'unmeasured',
      reason: `GitHub read failed: ${String(error.message).split('\n')[0]}`,
      missing: null,
    };
  }
  return {
    status: 'measured',
    repos,
    note: 'Deployments to reviewer-protected environments, plus runs still awaiting approval when collected.',
    requests: requests.sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) ||
        a.sourceRef.localeCompare(b.sourceRef)
    ),
  };
}

function readDatabase(sql) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const args = buildPsqlArgs(process.env.DATABASE_URL, sql);
  const result = spawnSync('psql', ['-q', '-t', ...args], {
    encoding: 'utf8',
    env: { ...process.env, PGOPTIONS: READ_ONLY_PGOPTIONS },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`psql exited ${result.status}`);
  return JSON.parse(result.stdout.trim());
}

export async function collect({
  end,
  days = WINDOW_DAYS,
  observedAt,
  dbExport,
}) {
  const window = coverageWindow(end, days);
  const observed = observedAt ?? new Date().toISOString();
  if (
    Date.parse(observed) <
    Date.parse(window.end) + APPEARANCE_BUDGET_SECONDS * 1000
  )
    throw new Error('collect after the window end plus the appearance budget');
  // Without the inbox no source's coverage is known, so a failed read stops
  // the run instead of scoring every request as missing.
  const db = fromDatabaseExport(
    dbExport ??
      readDatabase(inboxCoverageExportSql({ ...window, observedAt: observed }))
  );
  return {
    schema: INBOX_COVERAGE_INPUT_SCHEMA,
    window,
    observedAt: new Date(observed).toISOString(),
    sources: {
      summer: db.summer,
      linear: await collectLinear({ start: window.start }),
      ci: await collectCi(window),
      capy: exportedQuestions(dbExport?.sources?.capy, CAPY_UNMEASURED),
      claude: exportedQuestions(dbExport?.sources?.claude, CLAUDE_UNMEASURED),
    },
    inboxItems: db.inboxItems,
  };
}

function write(path, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (path) writeFileSync(path, text);
  else process.stdout.write(text);
}

async function main(argv) {
  const { command, flags } = parseArgs(argv);
  const days = flags.days ? Number(flags.days) : WINDOW_DAYS;
  if (command === 'sql') {
    if (!flags['observed-at'])
      throw new Error(
        'sql needs --observed-at (pass the same value to collect)'
      );
    const window = coverageWindow(flags.end, days);
    process.stdout.write(
      `${inboxCoverageExportSql({ ...window, observedAt: flags['observed-at'] })}\n`
    );
    return 0;
  }
  if (command === 'collect') {
    const dbExport = flags['db-export']
      ? JSON.parse(readFileSync(flags['db-export'], 'utf8'))
      : undefined;
    write(
      flags.out,
      await collect({
        end: flags.end,
        days,
        observedAt: flags['observed-at'],
        dbExport,
      })
    );
    return 0;
  }
  if (command === 'compute') {
    if (!flags.input) throw new Error('compute needs --input');
    write(
      flags.out,
      computeInboxCoverage(JSON.parse(readFileSync(flags.input, 'utf8')))
    );
    return 0;
  }
  process.stderr.write(
    'Usage: inbox-coverage.mjs sql|collect|compute (see header)\n'
  );
  return 64;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    code => process.exit(code),
    error => {
      process.stderr.write(`inbox-coverage: ${error.message}\n`);
      process.exit(2);
    }
  );
}
