#!/usr/bin/env node
/**
 * Pull Vercel runtime errors and warnings through `vercel logs` (never a log drain or paid
 * ingestion), sample, cluster by signature, and compare with the previous run.
 *
 *   node scripts/vercel-log-errors.mjs --state <file.json> [--projects jovie,jovie-eve-shadow] [--since 1h]
 *
 * Prints { items, spikes, perRoute } and rewrites --state with this run's signature counts. An item
 * is a NEW or RISING signature; the workflow files each through the remediation intake, which routes
 * to Summer the way a Sentry incident is routed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { observeCrons } from './lib/cron-failures.mjs';
import {
  cluster,
  diffSignatures,
  errorsPerRoute,
  LOG_SIGNATURE_SCHEMA,
  parseLogLines,
  remediationItems,
  routeSpikes,
} from './lib/log-signatures.mjs';
import { vercelBin } from './lib/vercel-cli.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const projects = opt(
  '--projects',
  'jovie,jovie-eve-shadow,log-your-body'
).split(',');
const since = opt('--since', '1h');
const statePath = opt('--state');
const bin = vercelBin();
const scope = process.env.VERCEL_SCOPE || 'jovie';
const previous =
  statePath && existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : { signatures: {}, routes: {} };

const next = {
  schema: LOG_SIGNATURE_SCHEMA,
  at: new Date().toISOString(),
  signatures: {},
  routes: {},
};
const items = [],
  spikes = [],
  perRoute = {};
const auth = process.env.VERCEL_TOKEN
  ? ['--token', process.env.VERCEL_TOKEN]
  : [];
if (projects.includes('jovie')) {
  const { crons } = JSON.parse(
    readFileSync(new URL('../apps/web/vercel.json', import.meta.url), 'utf8')
  );
  // Keep the last five minutes out of the read for log ingestion.
  const end = Math.floor(Date.now() / 1000) * 1000 - 300000;
  const start = end - 2 * 3600000;
  try {
    const lines = execFileSync(
      bin[0],
      [
        ...bin.slice(1),
        'logs',
        'requests',
        '-p',
        'jovie',
        '--scope',
        scope,
        '--environment',
        'production',
        '--query',
        'requestHostname:*.vercel.app AND requestMethod:GET AND requestPath:/api/cron/*',
        '--since',
        new Date(start).toISOString(),
        '--until',
        new Date(end).toISOString(),
        '--json',
        '-n',
        '500',
        ...auth,
      ],
      { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    next.crons = observeCrons(crons, previous.crons ?? {}, lines, start, end);
    if (previous.crons?.monitor?.alert)
      next.crons.monitor = {
        pending: [...(previous.crons.monitor.pending ?? []), 'recovered'],
      };
    else if (previous.crons?.monitor?.pending)
      next.crons.monitor = previous.crons.monitor;
  } catch {
    // Don't include CLI errors (arguments can contain credentials).
    console.error('::warning::Cron request history unavailable or incomplete');
    next.crons = {
      ...previous.crons,
      monitor: previous.crons?.monitor?.alert
        ? previous.crons.monitor
        : {
            alert: 'unavailable',
            pending: [
              ...(previous.crons?.monitor?.pending ?? []),
              'unavailable',
            ],
          },
    };
  }
}
for (const project of projects) {
  let records = [];
  for (const [level, limit] of [
    ['error', '500'],
    ['warning', '200'],
  ]) {
    try {
      const out = execFileSync(
        bin[0],
        [
          ...bin.slice(1),
          'logs',
          '-p',
          project,
          '--scope',
          scope,
          '--since',
          since,
          '-q',
          `level:${level}`,
          '--json',
          '-n',
          limit,
          ...auth,
        ],
        {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      );
      records = records.concat(parseLogLines(out));
    } catch {
      /* one project or level failing must not hide the others */
    }
  }
  const clusters = cluster(records);
  const routes = errorsPerRoute(records);
  perRoute[project] = routes;
  for (const c of clusters)
    next.signatures[`${project}|${c.signature}`] = c.count;
  for (const [route, n] of Object.entries(routes))
    next.routes[`${project}|${route}`] = n;
  const prevForProject = Object.fromEntries(
    Object.entries(previous.signatures)
      .filter(([k]) => k.startsWith(`${project}|`))
      .map(([k, v]) => [k.slice(project.length + 1), v])
  );
  const prevRoutes = Object.fromEntries(
    Object.entries(previous.routes)
      .filter(([k]) => k.startsWith(`${project}|`))
      .map(([k, v]) => [k.slice(project.length + 1), v])
  );
  const { fresh, rising } = diffSignatures(clusters, prevForProject);
  items.push(
    ...remediationItems({ fresh, rising, project }).map(i => ({
      ...i,
      project,
    }))
  );
  spikes.push(...routeSpikes(routes, prevRoutes).map(s => ({ project, ...s })));
}
if (statePath) writeFileSync(statePath, JSON.stringify(next));
process.stdout.write(
  `${JSON.stringify({ schema: LOG_SIGNATURE_SCHEMA, at: next.at, since, items: items.slice(0, 5), itemCount: items.length + Object.values(next.crons ?? {}).filter(job => job.pending?.length).length, spikes, perRoute })}\n`
);
