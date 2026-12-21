#!/usr/bin/env node
// api-budget: github-user-core 66/hr - one heartbeat gist update per check; checks are at most one a minute plus the 10-minute tick
// api-budget: linear-requests 200/hr - one search per check plus one create or close per changed card, at most one check a minute
/**
 * Rae's kanban health check on Gem (JOV-17773).
 *
 *   node scripts/rae-gem/rae-kanban-health.mjs check [--dry-run]
 *   node scripts/rae-gem/rae-kanban-health.mjs watch
 *   node scripts/rae-gem/rae-kanban-health.mjs deadman [--max-age-minutes 60]
 *
 * check: runs `hermes kanban diagnostics` on every board, files one
 * needs-tim JOV issue per stuck, stale or blocked card (the Ovie inbox reads
 * that label), closes the issue when the card clears, and publishes the
 * heartbeat that the hosted dead-man (automation-liveness) reads.
 * watch: runs check on the dispatcher's own block, failure and clear events and on
 * dispatcher errors in the gateway log, plus a 10-minute heartbeat tick.
 * deadman: exits 2 when no healthy tick landed within the window.
 *
 * Needs LINEAR_API_KEY (Doppler jovie-web/dev on Gem). Never prints a secret.
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { runGh } from '../../packages/api-client/gh.ts';
import { startFleetRun } from '../lib/fleet-ledger-client.mjs';
import {
  addLinearIssueComment,
  ensureLinearLabel,
  findLinearLabelId,
  JOVIE_TEAM_ID,
  linearGraphql,
} from '../lib/linear-issue-intake.mjs';
import {
  boardFindings,
  dispatcherFindings,
  envFindings,
  envProblemLines,
  FINGERPRINT_PREFIX,
  heartbeat,
  isDispatcherErrorLine,
  issueBody,
  issueTitle,
  syncPlan,
} from './rae-kanban-health-core.mjs';

const run = promisify(execFile);
const HERMES_HOME = process.env.HERMES_HOME ?? join(homedir(), '.hermes');
const HERMES = process.env.HERMES_BIN ?? join(homedir(), '.local/bin/hermes');
const STATE = process.env.RAE_GEM_STATE ?? join(HERMES_HOME, 'rae-gem');
const HEARTBEAT_FILE = join(STATE, 'heartbeat.json');
const GIST_ID_FILE = join(STATE, 'heartbeat-gist-id');
const GATEWAY_PID = join(STATE, 'gateway.pid');
const DISPATCH_ERROR_FILE = join(STATE, 'last-dispatcher-error');
const GATEWAY_LOG = join(HERMES_HOME, 'logs', 'gateway.log');
const NEEDS_TIM = 'needs-tim';
const TICK_MS = 10 * 60 * 1000;
const DEBOUNCE_MS = 5000;
const MIN_CHECK_INTERVAL_MS = 60_000;
const WATCH_KINDS =
  'blocked,gave_up,crashed,timed_out,reclaimed,unblocked,completed,archived';
const COMMAND_TIMEOUT_MS = 60_000;
const LEDGER_AGENT = 'gem-rae-kanban-health';

async function hermesJson(args) {
  const { stdout } = await run(HERMES, [...args, '--json'], {
    timeout: COMMAND_TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

async function hermesText(args) {
  const { stdout } = await run(HERMES, args, { timeout: COMMAND_TIMEOUT_MS });
  return stdout.trim();
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function gatewayUp() {
  try {
    const pid = Number(readFileSync(GATEWAY_PID, 'utf8').trim());
    if (!Number.isInteger(pid) || pid <= 0) return false;
    const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return cmd.includes('gateway');
  } catch {
    return false;
  }
}

function lastDispatcherErrorAgeSeconds(nowSeconds) {
  try {
    const at = Number(readFileSync(DISPATCH_ERROR_FILE, 'utf8').trim());
    return Number.isFinite(at) ? nowSeconds - at : null;
  } catch {
    return null;
  }
}

async function collect(nowSeconds) {
  const boards = (await hermesJson(['kanban', 'boards', 'list'])).filter(
    board => !board.archived
  );
  const findings = [];
  for (const board of boards) {
    const scope = ['kanban', '--board', board.slug];
    const diagnostics = await hermesJson([...scope, 'diagnostics']);
    const blocked = await hermesJson([...scope, 'list', '--status', 'blocked']);
    findings.push(
      ...boardFindings({ board: board.slug, diagnostics, blocked, nowSeconds })
    );
  }
  const enabled =
    (await hermesText(['config', 'get', 'kanban.dispatch_in_gateway'])) ===
    'true';
  findings.push(
    ...dispatcherFindings({
      enabled,
      lastErrorAgeSeconds: lastDispatcherErrorAgeSeconds(nowSeconds),
    })
  );
  const envPath = join(HERMES_HOME, '.env');
  if (existsSync(envPath))
    findings.push(
      ...envFindings(envProblemLines(readFileSync(envPath, 'utf8')))
    );
  return { boards: boards.map(b => b.slug), findings, enabled };
}

async function openHealthIssues(apiKey) {
  const result = await linearGraphql(
    {
      query: `
        query RaeHealthIssues($teamId: ID!, $prefix: String!) {
          issues(
            filter: {
              team: { id: { eq: $teamId } }
              title: { contains: $prefix }
              state: { type: { nin: ["completed", "canceled"] } }
            }
            first: 100
          ) { nodes { id identifier title } }
        }
      `,
      variables: { teamId: JOVIE_TEAM_ID, prefix: `${FINGERPRINT_PREFIX}:` },
      apiKey,
    },
    'rae_health_search'
  );
  if (!result.ok) throw new Error(`linear search failed: ${result.reason}`);
  return result.data?.issues?.nodes ?? [];
}

async function completedStateId(apiKey) {
  const result = await linearGraphql(
    {
      query: `query TeamStates($teamId: String!) {
        team(id: $teamId) { states { nodes { id name type } } }
      }`,
      variables: { teamId: JOVIE_TEAM_ID },
      apiKey,
    },
    'rae_health_states'
  );
  if (!result.ok) throw new Error(`linear states failed: ${result.reason}`);
  const states = result.data?.team?.states?.nodes ?? [];
  return (
    states.find(s => s.type === 'completed' && s.name === 'Done') ??
    states.find(s => s.type === 'completed')
  )?.id;
}

async function needsTimLabel(apiKey) {
  const found = await findLinearLabelId({
    name: NEEDS_TIM,
    apiKey,
    fetchImpl: fetch,
  });
  if (found.ok && found.id) return found;
  const ensured = await ensureLinearLabel({
    name: NEEDS_TIM,
    nodes: [],
    apiKey,
    fetchImpl: fetch,
    color: '#F2994A',
  });
  if (!ensured.ok || !ensured.id)
    throw new Error(`needs-tim label unavailable: ${ensured.reason}`);
  return ensured;
}

async function syncLinear(findings, { dryRun }) {
  const apiKey = process.env.LINEAR_API_KEY;
  if (!apiKey) throw new Error('LINEAR_API_KEY is not set');
  const plan = syncPlan(findings, await openHealthIssues(apiKey));
  if (dryRun)
    return {
      opened: plan.open.map(f => f.fingerprint),
      closed: plan.close.map(i => i.identifier),
      dryRun: true,
    };
  const label = await needsTimLabel(apiKey);
  const opened = [];
  for (const finding of plan.open) {
    const created = await linearGraphql(
      {
        query: `mutation RaeHealthCreate($input: IssueCreateInput!) {
          issueCreate(input: $input) { success issue { identifier } }
        }`,
        variables: {
          input: {
            teamId: JOVIE_TEAM_ID,
            title: issueTitle(finding),
            description: issueBody(finding),
            labelIds: [label.id],
            priority: finding.severity === 'critical' ? 1 : 2,
          },
        },
        apiKey,
      },
      'rae_health_create'
    );
    if (!created.ok) throw new Error(`linear create failed: ${created.reason}`);
    opened.push(created.data?.issueCreate?.issue?.identifier);
  }
  const closed = [];
  if (plan.close.length > 0) {
    const stateId = await completedStateId(apiKey);
    for (const issue of plan.close) {
      await addLinearIssueComment({
        issueId: issue.id,
        body: 'Cleared: the Rae kanban health check on Gem no longer reports this card.',
        apiKey,
      });
      const updated = await linearGraphql(
        {
          query: `mutation RaeHealthClose($id: String!, $stateId: String!) {
            issueUpdate(id: $id, input: { stateId: $stateId }) { success }
          }`,
          variables: { id: issue.id, stateId },
          apiKey,
        },
        'rae_health_close'
      );
      if (!updated.ok)
        throw new Error(`linear close failed: ${updated.reason}`);
      closed.push(issue.identifier);
    }
  }
  return { opened, closed };
}

async function publishHeartbeat(beat) {
  writeFileSync(HEARTBEAT_FILE, `${JSON.stringify(beat, null, 2)}\n`);
  if (!existsSync(GIST_ID_FILE))
    return { published: false, reason: 'no gist id' };
  const gistId = readFileSync(GIST_ID_FILE, 'utf8').trim();
  const env = { ...process.env };
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN'])
    delete env[name];
  const result = await runGh(
    [
      'api',
      '-X',
      'PATCH',
      `gists/${gistId}`,
      '-f',
      `files[rae-kanban-health.json][content]=${JSON.stringify(beat, null, 2)}`,
    ],
    { env }
  );
  if (result.code !== 0)
    throw new Error(
      `gist publish exited ${result.code}: ${result.stderr.slice(0, 200)}`
    );
  return { published: true };
}

async function openLedgerRun(now, dryRun) {
  if (dryRun) return { run: null, reason: 'dry run' };
  if (!process.env.FLEET_LEDGER_TOKEN)
    return { run: null, reason: 'FLEET_LEDGER_TOKEN is not set' };
  const runKey = `${LEDGER_AGENT}:${now.toISOString()}`;
  try {
    const run = await startFleetRun({
      agent: LEDGER_AGENT,
      idempotencyKey: runKey,
      runKey,
      triggerKind: 'event',
      deadlineMs: 5 * 60 * 1000,
    });
    return { run, reason: null };
  } catch (error) {
    return { run: null, reason: error.message };
  }
}

async function check({ dryRun = false } = {}) {
  mkdirSync(STATE, { recursive: true });
  const now = new Date();
  const ledger = await openLedgerRun(now, dryRun);
  const nowSeconds = Math.floor(now.getTime() / 1000);
  let collected = { boards: [], findings: [], enabled: false };
  let checkOk = true;
  const errors = [];
  try {
    collected = await collect(nowSeconds);
  } catch (error) {
    checkOk = false;
    errors.push(`collect: ${error.message}`);
  }
  let linear = null;
  if (checkOk) {
    try {
      linear = await syncLinear(collected.findings, { dryRun });
    } catch (error) {
      checkOk = false;
      errors.push(`linear: ${error.message}`);
    }
  }
  const beat = heartbeat({
    nowIso: now.toISOString(),
    previous: readJson(HEARTBEAT_FILE),
    gatewayUp: gatewayUp(),
    dispatcherEnabled: collected.enabled,
    checkOk,
    findings: collected.findings,
  });
  /** @type {{ published: boolean, reason?: string }} */
  let publish = { published: false, reason: 'dry run' };
  if (!dryRun) {
    try {
      publish = await publishHeartbeat(beat);
    } catch (error) {
      publish = { published: false, reason: 'error' };
      errors.push(`publish: ${error.message}`);
    }
  }
  if (ledger.run) {
    try {
      await ledger.run.finish(checkOk ? 'succeeded' : 'failed', {
        ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
        data: { findings: collected.findings.length, healthy: beat.healthy },
      });
    } catch (error) {
      ledger.reason = `finish: ${error.message}`;
    }
  }
  const report = {
    ...beat,
    ledger: {
      written: Boolean(ledger.run) && !ledger.reason,
      reason: ledger.reason,
    },
    boards: collected.boards,
    fingerprints: collected.findings.map(f => f.fingerprint),
    linear,
    publish,
    errors,
  };
  console.log(JSON.stringify(report));
  return report;
}

function watch() {
  let timer = null;
  let running = false;
  let again = false;
  let lastCheckAt = 0;
  const watchers = new Map();
  const trigger = () => {
    clearTimeout(timer);
    const wait = Math.max(
      DEBOUNCE_MS,
      lastCheckAt + MIN_CHECK_INTERVAL_MS - Date.now()
    );
    timer = setTimeout(tick, wait);
  };
  const ensureWatchers = boards => {
    for (const slug of boards) {
      if (watchers.has(slug)) continue;
      const child = spawn(
        HERMES,
        ['kanban', '--board', slug, 'watch', '--kinds', WATCH_KINDS],
        {
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      );
      child.stdout.on('data', trigger);
      child.on('exit', () => watchers.delete(slug));
      watchers.set(slug, child);
    }
  };
  async function tick() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    lastCheckAt = Date.now();
    try {
      const report = await check();
      ensureWatchers(report.boards);
    } finally {
      running = false;
      if (again) {
        again = false;
        trigger();
      }
    }
  }
  const tail = spawn('tail', ['-n', '0', '-F', GATEWAY_LOG], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  tail.stdout.on('data', chunk => {
    if (String(chunk).split('\n').some(isDispatcherErrorLine)) {
      writeFileSync(DISPATCH_ERROR_FILE, String(Math.floor(Date.now() / 1000)));
      trigger();
    }
  });
  const stop = () => {
    tail.kill();
    for (const child of watchers.values()) child.kill();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  // watcher: trigger=heartbeat for the hosted dead-man; card events and dispatcher errors drive every other check calls/day=144 gist PATCH + 144 Linear search cost=$0 (included GitHub and Linear quota) stop=rae-gem.sh stop breaker=one check at a time, at most one a minute
  setInterval(tick, TICK_MS);
  tick();
}

function deadman(maxAgeMinutes) {
  const beat = readJson(HEARTBEAT_FILE);
  const last = beat?.at ? Date.parse(beat.at) : Number.NaN;
  const ageMinutes = Number.isFinite(last) ? (Date.now() - last) / 60000 : null;
  const stale = ageMinutes === null || ageMinutes > maxAgeMinutes;
  console.log(
    JSON.stringify({
      lastHealthyAt: beat?.at ?? null,
      ageMinutes,
      maxAgeMinutes,
      stale,
    })
  );
  process.exitCode = stale ? 2 : 0;
}

const [command = 'check', ...rest] = process.argv.slice(2);
if (command === 'check') {
  const report = await check({ dryRun: rest.includes('--dry-run') });
  process.exitCode = report.errors.length === 0 ? 0 : 1;
} else if (command === 'watch') {
  mkdirSync(STATE, { recursive: true });
  watch();
} else if (command === 'deadman') {
  const at = rest.indexOf('--max-age-minutes');
  deadman(at >= 0 ? Number(rest[at + 1]) : 60);
} else {
  console.error(`unknown command: ${command}`);
  process.exitCode = 64;
}
