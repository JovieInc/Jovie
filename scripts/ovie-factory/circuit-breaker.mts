// controller: per-surface circuit breaker (JOV-16646, JOV-17529). Pure state machine over an append-only
//   ledger; no model calls. Trip sources record events; runs ask `gate` before they start.
//   ledger=$CIRCUIT_BREAKER_LEDGER or <LANES_STATE>/runs/circuit-breaker.jsonl (jovie-circuit-breaker/v1)
//   stop=closes only after the repair merges, deploys where it tripped, and one probe passes with the surface quiet
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { linear } from './dispatch.mts';
import { fileOrComment } from './linear-incident.mts';

export const SCHEMA = 'jovie-circuit-breaker/v1';
export const QUIET_MS = 15 * 60_000;
export const ESCALATE_MS = 4 * 3600_000;
const SURFACE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export type Source =
  | 'test'
  | 'cert'
  | 'sentry_new'
  | 'sentry_spike'
  | 'canary'
  | 'probe';
export type BreakerEvent =
  | {
      type: 'failure';
      surface: string;
      at: string;
      source: Source;
      env: string;
      fingerprint: string;
      reason: string;
    }
  | { type: 'repair_filed'; surface: string; at: string; issue: string }
  | {
      type: 'repair_merged';
      surface: string;
      at: string;
      pr: string;
      sha: string;
    }
  | {
      type: 'deployed';
      surface: string;
      at: string;
      env: string;
      sha: string;
      /** Merged repair SHAs this deploy contains (ancestors of `sha`). */
      includes?: string[];
    }
  | { type: 'probe'; surface: string; at: string; env: string; ok: boolean }
  | { type: 'escalated'; surface: string; at: string }
  | { type: 'run_blocked'; surface: string; at: string; runner: string };

export type Phase = 'closed' | 'open' | 'half_open';
export type SurfaceState = {
  surface: string;
  phase: Phase;
  since: string | null;
  reason: string | null;
  env: string | null;
  fingerprint: string | null;
  lastFailureAt: string | null;
  issue: string | null;
  pr: string | null;
  sha: string | null;
  deployedAt: string | null;
  escalated: boolean;
  opens: number;
  failuresWhileOpen: number;
  blocked: number;
  closedDurationsMs: number[];
};
export type BreakerAction = {
  kind: 'file_repair' | 'escalate';
  surface: string;
  title: string;
  body: string;
  /** One per trip and kind: concurrent `act` runs file one Linear issue. */
  idempotencyKey: string;
};

function blank(surface: string): SurfaceState {
  return {
    surface,
    phase: 'closed',
    since: null,
    reason: null,
    env: null,
    fingerprint: null,
    lastFailureAt: null,
    issue: null,
    pr: null,
    sha: null,
    deployedAt: null,
    escalated: false,
    opens: 0,
    failuresWhileOpen: 0,
    blocked: 0,
    closedDurationsMs: [],
  };
}

export function validate(event: BreakerEvent): BreakerEvent {
  if (!event || typeof event !== 'object')
    throw new Error('event must be an object');
  if (!SURFACE.test(event.surface ?? ''))
    throw new Error(`invalid surface: ${event.surface}`);
  if (Number.isNaN(Date.parse(event.at ?? '')))
    throw new Error(`invalid at: ${event.at}`);
  const need: Record<BreakerEvent['type'], string[]> = {
    failure: ['source', 'env', 'fingerprint', 'reason'],
    repair_filed: ['issue'],
    repair_merged: ['pr', 'sha'],
    deployed: ['env', 'sha'],
    probe: ['env'],
    escalated: [],
    run_blocked: ['runner'],
  };
  const fields = need[event.type];
  if (!fields)
    throw new Error(`unknown event type: ${(event as { type: string }).type}`);
  for (const f of fields)
    if (typeof (event as Record<string, unknown>)[f] !== 'string')
      throw new Error(`${event.type} needs ${f}`);
  if (event.type === 'probe' && typeof event.ok !== 'boolean')
    throw new Error('probe needs ok');
  if (
    event.type === 'deployed' &&
    event.includes !== undefined &&
    !(
      Array.isArray(event.includes) &&
      event.includes.every(sha => typeof sha === 'string')
    )
  )
    throw new Error('deployed includes must be a list of SHAs');
  return event;
}

function trip(s: SurfaceState, e: Extract<BreakerEvent, { type: 'failure' }>) {
  Object.assign(s, {
    phase: 'open',
    since: e.at,
    reason: `${e.source} failure on ${e.env}: ${e.reason}`.slice(0, 300),
    env: e.env,
    fingerprint: e.fingerprint,
    pr: null,
    sha: null,
    deployedAt: null,
    escalated: false,
    opens: s.opens + 1,
  });
}

/** The later of two timestamps: a late-recorded failure never shortens the quiet window. */
function latest(a: string | null, b: string): string {
  return a && Date.parse(a) >= Date.parse(b) ? a : b;
}

export function apply(s: SurfaceState, e: BreakerEvent): SurfaceState {
  switch (e.type) {
    case 'failure':
      s.lastFailureAt = latest(s.lastFailureAt, e.at);
      if (s.phase === 'closed') trip(s, e);
      else if (s.phase === 'half_open') {
        s.failuresWhileOpen++;
        Object.assign(s, {
          phase: 'open',
          pr: null,
          sha: null,
          deployedAt: null,
        });
        s.reason =
          `fix did not hold: ${e.source} failure on ${e.env}: ${e.reason}`.slice(
            0,
            300
          );
      } else s.failuresWhileOpen++;
      break;
    case 'repair_filed':
      if (s.phase !== 'closed' && !s.issue) s.issue = e.issue;
      break;
    case 'repair_merged':
      if (s.phase === 'open')
        Object.assign(s, {
          phase: 'half_open',
          pr: e.pr,
          sha: e.sha,
          deployedAt: null,
        });
      break;
    case 'deployed':
      // A deploy usually ships a later main HEAD; it resumes the flow when it
      // contains the repair merge (`includes`, filled by deployContains).
      if (
        s.phase === 'half_open' &&
        e.env === s.env &&
        s.sha !== null &&
        (e.sha === s.sha || (e.includes ?? []).includes(s.sha))
      )
        s.deployedAt = e.at;
      break;
    case 'probe': {
      if (s.phase !== 'half_open' || e.env !== s.env || !s.deployedAt) break;
      const quiet =
        !s.lastFailureAt ||
        Date.parse(e.at) - Date.parse(s.lastFailureAt) >= QUIET_MS;
      if (e.ok && quiet && Date.parse(e.at) >= Date.parse(s.deployedAt)) {
        s.closedDurationsMs.push(
          Date.parse(e.at) - Date.parse(s.since ?? e.at)
        );
        Object.assign(s, {
          phase: 'closed',
          since: e.at,
          reason: `closed after ${s.pr} deployed to ${s.env} and a probe passed`,
          issue: null,
          pr: null,
          sha: null,
          deployedAt: null,
          escalated: false,
          failuresWhileOpen: 0,
        });
      } else if (!e.ok) {
        s.lastFailureAt = latest(s.lastFailureAt, e.at);
        s.failuresWhileOpen++;
        Object.assign(s, {
          phase: 'open',
          pr: null,
          sha: null,
          deployedAt: null,
          reason: `probe failed on ${e.env} after ${s.pr}`,
        });
      }
      break;
    }
    case 'escalated':
      if (s.phase !== 'closed') s.escalated = true;
      break;
    case 'run_blocked':
      s.blocked++;
      break;
  }
  return s;
}

/**
 * Applies events in ledger (append) order. `at` comes from each recorder's
 * clock, so sorting by it could put a deploy before the merge it ships and
 * the breaker would never resume; `at` only measures durations.
 */
export function reduce(events: BreakerEvent[]): Record<string, SurfaceState> {
  const surfaces: Record<string, SurfaceState> = {};
  for (const e of events) apply((surfaces[e.surface] ??= blank(e.surface)), e);
  return surfaces;
}

/**
 * Before recording a deploy: name the merged repair it contains when it ships
 * a later commit. `isAncestor(a, b)` is true when commit a is in b's history.
 */
export function deployContains(
  surfaces: Record<string, SurfaceState>,
  event: BreakerEvent,
  isAncestor: (ancestor: string, descendant: string) => boolean
): BreakerEvent {
  if (event.type !== 'deployed') return event;
  const s = surfaces[event.surface];
  if (!s || s.phase !== 'half_open' || s.env !== event.env || !s.sha)
    return event;
  if (s.sha === event.sha || (event.includes ?? []).includes(s.sha))
    return event;
  if (!isAncestor(s.sha, event.sha)) return event;
  return { ...event, includes: [...(event.includes ?? []), s.sha] };
}

/** `git merge-base --is-ancestor`; anything but a clean yes is no (stays open). */
export function gitIsAncestor(ancestor: string, descendant: string): boolean {
  const run = spawnSync(
    'git',
    ['merge-base', '--is-ancestor', ancestor, descendant],
    { stdio: 'ignore' }
  );
  return run.status === 0;
}

export function actions(
  surfaces: Record<string, SurfaceState>,
  now: string
): BreakerAction[] {
  const out: BreakerAction[] = [];
  for (const s of Object.values(surfaces)) {
    if (s.phase === 'closed') continue;
    const detail = `Surface: ${s.surface}\nPhase: ${s.phase} since ${s.since}\nEnvironment: ${s.env}\nFingerprint: ${s.fingerprint}\nReason: ${s.reason}\n\nWhile open, agent runs, walks, synthetic traffic and test signups skip this surface (\`circuit-breaker.mts gate ${s.surface}\`). It closes only after the repair PR merges, deploys to ${s.env}, and one probe passes with the surface quiet for ${QUIET_MS / 60_000} minutes. Real customer traffic is never gated. JOV-16646.`;
    if (!s.issue)
      out.push({
        kind: 'file_repair',
        surface: s.surface,
        title: `Circuit breaker: repair ${s.surface} (${s.fingerprint})`,
        body: detail,
        idempotencyKey: `circuit-breaker:${s.surface}:${s.since}:file_repair`,
      });
    if (
      !s.escalated &&
      s.since &&
      Date.parse(now) - Date.parse(s.since) >= ESCALATE_MS
    )
      out.push({
        kind: 'escalate',
        surface: s.surface,
        title: `Circuit breaker: ${s.surface} open over ${ESCALATE_MS / 3600_000}h`,
        body: detail,
        idempotencyKey: `circuit-breaker:${s.surface}:${s.since}:escalate`,
      });
  }
  return out;
}

export function gate(
  surfaces: Record<string, SurfaceState>,
  surface: string,
  probe = false
): { allowed: boolean; reason: string } {
  const s = surfaces[surface];
  if (!s || s.phase === 'closed')
    return { allowed: true, reason: 'breaker closed' };
  if (probe && s.phase === 'half_open' && s.deployedAt)
    return {
      allowed: true,
      reason: `probe run allowed: ${s.pr} deployed to ${s.env}`,
    };
  return {
    allowed: false,
    reason: `breaker open: ${s.surface} ${s.phase} since ${s.since} (${s.reason})`,
  };
}

export function metrics(surfaces: Record<string, SurfaceState>) {
  const durations = Object.values(surfaces)
    .flatMap(s => s.closedDurationsMs)
    .sort((a, b) => a - b);
  return {
    breaker_open_count: Object.values(surfaces).filter(
      s => s.phase !== 'closed'
    ).length,
    opens_total: Object.values(surfaces).reduce((n, s) => n + s.opens, 0),
    median_time_to_close_ms: durations.length
      ? durations[Math.floor((durations.length - 1) / 2)]
      : null,
    internal_runs_avoided: Object.values(surfaces).reduce(
      (n, s) => n + s.blocked,
      0
    ),
  };
}

export function ledgerPath(env = process.env) {
  if (env.CIRCUIT_BREAKER_LEDGER) return env.CIRCUIT_BREAKER_LEDGER;
  const state =
    env.LANES_STATE ?? join(homedir(), '.local', 'state', 'jovie-lanes');
  return join(state, 'runs', 'circuit-breaker.jsonl');
}

export function readLedger(
  path: string,
  onSkip: (line: number, reason: string) => void = (line, reason) =>
    console.error(`circuit-breaker: skipped ledger row ${line}: ${reason}`)
): BreakerEvent[] {
  if (!existsSync(path)) return [];
  const events: BreakerEvent[] = [];
  const lines = readFileSync(path, 'utf8').split('\n');
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (row.schema === SCHEMA) events.push(validate(row.event));
    } catch (error) {
      // A torn row is a write that never returned; say so instead of hiding it.
      onSkip(i + 1, error instanceof Error ? error.message : String(error));
    }
  }
  return events;
}

/** True when the file is empty or already ends with a newline. */
function endsWithNewline(path: string): boolean {
  if (!existsSync(path)) return true;
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    if (size === 0) return true;
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, size - 1);
    return last[0] === 0x0a;
  } finally {
    closeSync(fd);
  }
}

export function record(path: string, event: BreakerEvent) {
  validate(event);
  mkdirSync(dirname(path), { recursive: true });
  // A writer that died mid-row left no newline; without one this event would
  // be glued onto the torn row and lost with it (a failure that never trips).
  const lead = endsWithNewline(path) ? '' : '\n';
  appendFileSync(path, `${lead}${JSON.stringify({ schema: SCHEMA, event })}\n`);
}

if (import.meta.main) {
  const [command, arg, ...rest] = process.argv.slice(2);
  const path = ledgerPath();
  const now = new Date().toISOString();
  if (command === 'record' && arg) {
    record(
      path,
      deployContains(reduce(readLedger(path)), JSON.parse(arg), gitIsAncestor)
    );
    const surfaces = reduce(readLedger(path));
    console.log(
      JSON.stringify(
        {
          state: surfaces[JSON.parse(arg).surface],
          actions: actions(surfaces, now),
        },
        null,
        2
      )
    );
  } else if (command === 'gate' && arg) {
    const verdict = gate(
      reduce(readLedger(path)),
      arg,
      rest.includes('--probe')
    );
    if (!verdict.allowed) {
      const runner =
        rest.find(r => r.startsWith('--runner='))?.slice(9) ?? 'unknown';
      record(path, { type: 'run_blocked', surface: arg, at: now, runner });
    }
    console.log(verdict.reason);
    process.exitCode = verdict.allowed ? 0 : 3;
  } else if (command === 'act') {
    const client = linear();
    for (const action of actions(reduce(readLedger(path)), now)) {
      const incident = await fileOrComment(client, {
        title: action.title,
        body: action.body,
        priority: action.kind === 'escalate' ? 1 : 2,
        relatedTo: 'JOV-16646',
        idempotencyKey: action.idempotencyKey,
      });
      record(
        path,
        action.kind === 'file_repair'
          ? {
              type: 'repair_filed',
              surface: action.surface,
              at: now,
              issue: incident.identifier,
            }
          : { type: 'escalated', surface: action.surface, at: now }
      );
      console.log(
        `${action.kind} ${action.surface}: ${incident.identifier}${incident.created ? ' (new)' : ''}`
      );
    }
  } else if (command === 'status') {
    const surfaces = reduce(readLedger(path));
    console.log(
      JSON.stringify(
        {
          ledger: path,
          surfaces,
          actions: actions(surfaces, now),
          metrics: metrics(surfaces),
        },
        null,
        2
      )
    );
  } else {
    console.error(
      'Usage: circuit-breaker.mts record <event-json> | act | gate <surface> [--probe] [--runner=<name>] | status'
    );
    process.exitCode = 2;
  }
}
