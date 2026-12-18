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
// through another read-only channel. A source it cannot read is written as
// unmeasured with the reason, never as zero. compute only reads the snapshot.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { withLinearRetry } from './lib/linear-retry.mjs';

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
    'Capy thread asks (needs_you) are only readable inside Capy; no read credential for them exists in Doppler jovie-web/dev or CI.',
  missing:
    'A read-only Capy API credential that lists open and closed thread asks with created times, stored in Doppler. Creating one needs Tim.',
};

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
      id identifier createdAt completedAt canceledAt
      labels { nodes { name } }
      history(first: 100) { nodes { createdAt addedLabels { name } } }
    }
  }
}`;

async function linearPage(apiKey, variables) {
  return withLinearRetry(
    async () => {
      try {
        const response = await fetch('https://api.linear.app/graphql', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: apiKey,
          },
          body: JSON.stringify({ query: LINEAR_QUERY, variables }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok)
          return { ok: false, reason: `linear_${response.status}` };
        const body = await response.json();
        if (body.errors?.length)
          return { ok: false, reason: 'linear_graphql_error' };
        return { ok: true, data: body.data.issues };
      } catch {
        return { ok: false, reason: 'linear_transport' };
      }
    },
    { op: 'inbox-coverage read', fingerprint: 'needs-tim labels' }
  );
}

export async function collectLinear({
  start,
  apiKey = process.env.LINEAR_API_KEY,
}) {
  if (!apiKey)
    return {
      status: 'unmeasured',
      reason: 'LINEAR_API_KEY is not set',
      missing: 'LINEAR_API_KEY (exists in Doppler jovie-web/dev)',
    };
  const requests = [];
  let after = null;
  for (let page = 0; page < 40; page += 1) {
    const result = await linearPage(apiKey, {
      after,
      since: start,
      labels: LINEAR_NEEDS_TIM_LABELS,
    });
    if (!result.ok)
      return {
        status: 'unmeasured',
        reason: `Linear read failed (${result.reason})`,
        missing: null,
      };
    for (const issue of result.data.nodes) {
      const request = linearNeedsTimRequest(issue);
      if (request) requests.push(request);
    }
    if (!result.data.pageInfo.hasNextPage) {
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
    after = result.data.pageInfo.endCursor;
  }
  return {
    status: 'unmeasured',
    reason: 'Linear pagination exceeded 40 pages',
    missing: null,
  };
}

function ghJson(path) {
  return JSON.parse(
    execFileSync('gh', ['api', path], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    })
  );
}

export function collectCi({ start, end, repos = CI_REPOS, gh = ghJson }) {
  const requests = [];
  try {
    for (const repo of repos) {
      const environments =
        gh(`repos/${repo}/environments?per_page=100`).environments ?? [];
      const gated = environments.filter(env =>
        (env.protection_rules ?? []).some(
          rule => rule.type === 'required_reviewers'
        )
      );
      for (const env of gated) {
        const deployments = gh(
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
      const runs = gh(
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
  let db;
  try {
    const exported =
      dbExport ??
      readDatabase(inboxCoverageExportSql({ ...window, observedAt: observed }));
    db = fromDatabaseExport(exported);
  } catch (error) {
    const reason = `database read failed: ${error.message}`;
    db = {
      summer: {
        status: 'unmeasured',
        reason,
        missing: 'read-only DATABASE_URL for jovie-web production',
      },
      inboxItems: [],
      inboxUnreadable: reason,
    };
  }
  return {
    schema: INBOX_COVERAGE_INPUT_SCHEMA,
    window,
    observedAt: new Date(observed).toISOString(),
    sources: {
      summer: db.summer,
      linear: await collectLinear({ start: window.start }),
      ci: collectCi(window),
      capy: CAPY_UNMEASURED,
    },
    inboxItems: db.inboxItems,
    ...(db.inboxUnreadable ? { inboxUnreadable: db.inboxUnreadable } : {}),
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
