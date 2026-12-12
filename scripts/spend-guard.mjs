#!/usr/bin/env node
/**
 * Vercel spend guard. Reads budget, usage and project settings with the Vercel CLI (VERCEL_TOKEN or
 * the local login), evaluates scripts/lib/spend-guard.mjs, and prints one JSON report.
 *
 *   node scripts/spend-guard.mjs [--apply] [--audit <file.jsonl>] [--now <ISO>]
 *
 * Without --apply it is read-only. --apply performs only the actions the policy marks autoApply
 * (setting a project's ignored-build command), each logged to the audit trail with the previous
 * value so it can be reverted. It never changes a budget.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAnomalies,
  dailySeries,
  evaluate,
  oneLiner,
  periodEndFor,
  project,
  projectAnomalies,
  projectTotals,
  serviceAnomalies,
  topDriver,
  totalCost,
} from './lib/spend-guard.mjs';
import { usageCommandShapes, vercelBin } from './lib/vercel-cli.mjs';

// JOV-17077 sets the advisory monthly target separately from the provider cap.
const PACE_TARGET_USD = 100;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const policyFile = JSON.parse(
  readFileSync(resolve(ROOT, 'ops/registry/vercel-projects.json'), 'utf8')
);
const ledger = JSON.parse(
  readFileSync(resolve(ROOT, 'ops/registry/spend.json'), 'utf8')
);
const registryUsd = ledger.providers.find(row => row.id === 'vercel-team-usage')
  ?.cap?.amountUsd;
if (!Number.isFinite(registryUsd) || registryUsd <= 0)
  throw new Error('Spend registry is missing a valid vercel-team-usage cap');

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = n => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const now = opt('--now') ? new Date(opt('--now')) : new Date();
const scope = process.env.VERCEL_SCOPE || policyFile.team;
const bin = vercelBin();

function vercel(rest) {
  try {
    const out = execFileSync(
      bin[0],
      [
        ...bin.slice(1),
        ...rest,
        '--scope',
        scope,
        ...(process.env.VERCEL_TOKEN
          ? ['--token', process.env.VERCEL_TOKEN]
          : []),
      ],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        // stderr is captured, never inherited: the CLI's own message names the
        // renamed subcommand or the failing endpoint, which is the one thing a
        // blind-guard red has to carry. `error.message` is deliberately unused
        // because execFileSync embeds the argv, and argv carries --token.
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const start = out.search(/[[{]/u);
    return JSON.parse(out.slice(start));
  } catch (error) {
    const token = process.env.VERCEL_TOKEN;
    const stderr = String(error?.stderr ?? '');
    const cause = (token ? stderr.split(token).join('[redacted]') : stderr)
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .slice(-2)
      .join(' | ');
    throw new Error(
      `Vercel ${rest.join(' ')} read or command failed${cause ? `: ${cause}` : ''}`
    );
  }
}

/**
 * Usage reads, newest command shape first. CLI 68 renamed `vercel usage` to
 * `vercel billing usage` with identical flags and JSON; trying both keeps one
 * CLI generation from blinding the guard (TIM-284).
 */
const CLI_WITHOUT_COMMAND =
  /unknown command|unknown subcommand|not a vercel command/i;
function usage(rest) {
  let first;
  let last;
  for (const shape of usageCommandShapes(rest)) {
    try {
      return vercel(shape);
    } catch (error) {
      if (!first) first = error;
      last = error;
    }
  }
  // The newest command's answer is the real one: a missing billing day or a
  // denied token reads the same through both shapes, and reporting the fallback
  // attempt's "unknown command" would hide it. Only when the CLI does not know
  // the new command at all is the older shape's answer the meaningful one.
  throw CLI_WITHOUT_COMMAND.test(String(first?.message)) ? last : first;
}
/** Vercel usage days are midnight to midnight Los Angeles time. */
const isoDay = d =>
  d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const cycleStart = (d, day) => {
  d = new Date(isoDay(d));
  const s = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day));
  if (d.getUTCDate() < day) s.setUTCMonth(s.getUTCMonth() - 1);
  return s;
};

/** Read the team budget without using a stale policy amount as a fallback. */
function readTeamBudget() {
  for (const args of [
    ['billing', 'budgets', 'inspect', '--json'],
    ['budgets', 'inspect', '--json'],
    ['budgets', '--format', 'json'],
  ]) {
    try {
      const r = vercel(args);
      const b = r.budgets?.find(x => x.scope === 'team') ?? r.budget ?? r;
      const amountUsd = Number(b.amount ?? b.amountUsd);
      if (
        (!b.scope || b.scope === 'team') &&
        (!b.amountUnit || b.amountUnit === 'usd') &&
        Number.isFinite(amountUsd) &&
        amountUsd > 0
      ) {
        return { ...b, amountUsd, currentSpend: r.spend?.currentSpend };
      }
    } catch {
      /* try the next CLI shape */
    }
  }
  throw new Error('Vercel live team budget is unavailable');
}
const team = readTeamBudget();
const budgetUsd = team.amountUsd;
const start = cycleStart(now, policyFile.budget.cycleStartDay);
const spentUsd = Number.isFinite(team.currentSpend)
  ? team.currentSpend
  : totalCost(
      usage(['--since', start.toISOString().slice(0, 10), '--json']).services
    ) * policyFile.spentCalibration.factor;
const series = dailySeries(
  usage([
    '--breakdown',
    'daily',
    '--since',
    isoDay(new Date(now.getTime() - 15 * 86_400_000)),
    '--json',
  ])
);
const baseline = projectTotals(
  usage([
    '--group-by',
    'project',
    '--since',
    isoDay(new Date(now.getTime() - 8 * 86_400_000)),
    '--until',
    isoDay(new Date(now.getTime() - 86_400_000)),
    '--json',
  ])
);
// An unavailable read is not evidence of zero usage: a failed read must reach
// the workflow's protection-failure path instead of evaluating an invented
// empty map. The current billing day is the one exception, and only when the
// provider says so in its own words: a partial day can have no rows yet, while
// the baseline read in the line above proved the provider is reachable
// (2026-12-10: the guard went blind every hour on exactly this window).
const PARTIAL_DAY_READ =
  /billing cost data is unavailable|no active subscription|before the team's billing data starts/i;
let todayTotals;
let todayReadUnavailable = null;
try {
  todayTotals = projectTotals(
    usage(['--group-by', 'project', '--since', isoDay(now), '--json'])
  );
} catch (error) {
  if (!PARTIAL_DAY_READ.test(String(error?.message))) throw error;
  todayTotals = {};
  todayReadUnavailable = `current billing day has no settled rows yet: ${String(
    error.message
  ).slice(0, 300)}`;
}
const la = new Date(
  now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })
);
const hoursElapsed = la.getHours() + la.getMinutes() / 60;

const apiProjects = vercel(['api', '/v9/projects?limit=100']).projects ?? [];
const projects = apiProjects.map(p => ({
  id: p.id,
  name: p.name,
  ignoreCommand: p.commandForIgnoringBuildStep ?? null,
  active: Boolean(p.latestDeployments?.length || p.targets?.production),
}));
const buildCounts = {};
try {
  const since = now.getTime() - 24 * 3_600_000;
  const deployments =
    vercel(['api', `/v6/deployments?limit=100&since=${since}`]).deployments ??
    [];
  for (const d of deployments) {
    const name = d.name,
      hour = Math.floor((now.getTime() - d.createdAt) / 3_600_000);
    if (hour < 0 || hour > 23) continue;
    (buildCounts[name] ??= new Array(24).fill(0))[23 - hour] += 1;
  }
} catch {
  /* deployment counts are best-effort */
}

const policy = Object.fromEntries(
  Object.entries(policyFile.projects)
    .filter(([, v]) => v.ignoreCommand)
    .map(([k, v]) => [k, { ignoreCommand: v.ignoreCommand }])
);
const anomalies = [
  ...projectAnomalies({ todayTotals, baselineTotals: baseline, hoursElapsed }),
  ...buildAnomalies(buildCounts),
  ...serviceAnomalies(series, { now }),
];
const periodEnd = periodEndFor(now, policyFile.budget.cycleStartDay);
const paceProjection = project({
  series,
  spentUsd,
  budgetUsd: PACE_TARGET_USD,
  periodEnd,
  now,
});
const budgetDrift =
  budgetUsd === registryUsd
    ? null
    : `Vercel team budget drift: registry $${registryUsd}, live $${budgetUsd}`;
const previousDay = new Date(Date.parse(isoDay(now)) - 86_400_000)
  .toISOString()
  .slice(0, 10);
const previousClosedDay = {
  day: previousDay,
  spentUsd: series.find(d => d.day === previousDay)?.usd ?? null,
};
const report = evaluate({
  budgetUsd,
  spentUsd,
  series,
  periodEnd,
  now,
  anomalies,
  projects,
  policy,
  watch: Object.keys(policyFile.projects),
});
const today = series.find(d => d.day === isoDay(now)) ?? series.at(-1);
const driver = topDriver(today?.services);
const unprotected = projects
  .filter(p => policyFile.projects[p.name] && !p.ignoreCommand && p.active)
  .map(p => p.name);

const audit = opt('--audit') ?? process.env.SPEND_GUARD_AUDIT;
const log = entry => {
  if (audit)
    appendFileSync(
      audit,
      `${JSON.stringify({ at: new Date().toISOString(), actor: 'spend-guard', ...entry })}\n`
    );
};
const autoFixed = [];
for (const a of report.actions.filter(x => x.autoApply)) {
  if (!flag('--apply')) {
    log({ ...a, applied: false, reason: 'dry-run' });
    continue;
  }
  try {
    vercel([
      'api',
      `/v9/projects/${a.projectId}`,
      '-X',
      'PATCH',
      '-F',
      `commandForIgnoringBuildStep=${a.to}`,
    ]);
    autoFixed.push(`ignored-build:${a.project}`);
    log({ ...a, applied: true });
  } catch (error) {
    log({ ...a, applied: false, error: String(error.message).slice(0, 200) });
  }
}
const percent = (spentUsd / budgetUsd) * 100;
const alertMessage = oneLiner({
  percent,
  spentUsd,
  budgetUsd,
  projectedPauseDate: report.projection.projectedPauseDate,
  driver: anomalies[0]
    ? `${anomalies[0].project} (${('resource' in anomalies[0] && anomalies[0].resource) || driver?.resource || 'unknown resource'}, ${anomalies[0].kind})`
    : driver
      ? `${driver.resource} $${driver.usd.toFixed(2)}/day`
      : undefined,
  autoFixed,
  decision: report.level >= 75 ? 'raise budget or accept pause' : undefined,
});
const crossing =
  spentUsd >= PACE_TARGET_USD
    ? 'already reached'
    : (paceProjection.projectedPauseDate ?? 'not projected this cycle');
const pace = `cycle-end $${paceProjection.projectedUsd.toFixed(2)} at $${paceProjection.ratePerDayUsd.toFixed(2)}/day, $${PACE_TARGET_USD} crossing: ${crossing}`;
const priorSpend =
  previousClosedDay.spentUsd === null
    ? 'unavailable'
    : `$${previousClosedDay.spentUsd.toFixed(2)}`;
const message = `${alertMessage} | ${pace} | ${previousDay} PT charges: ${priorSpend}`;
process.stdout.write(
  `${JSON.stringify({ ...report, periodEnd, registryUsd, paceTargetUsd: PACE_TARGET_USD, paceProjection, budgetDrift, previousClosedDay, unprotectedProjects: unprotected, todayReadUnavailable, message, webhookConfigured: Boolean(team.webhookUrl) })}\n`
);
