// watcher: trigger=no Capy webhook for failed threads; hourly Capy automation (schedule, America/Los_Angeles)
//   calls/day=24 runs x (10 thread reads + 5 charter reads + 5 comment reads + <=10 sends) = 720 worst case
//   cost=0: model on the Codex subscription (Sol), Capy and Linear reads are free
//   stop=permanent captain health signal; exit review Dec 28 (JOV-17329)
//   breaker=3 stalls in 30 min -> hold retries, alert once; closes on the next run under that rate
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  type BlueClassification,
  blueNoteSteerMessage,
  classifyBlueNote,
  factoryFailureFingerprint,
  MAX_BLUE_AUTO_STEERS,
} from './captain-watchdog-blue-note.mts';

export type Status =
  | 'working'
  | 'waiting'
  | 'idle'
  | 'failed'
  | 'archived'
  | 'missing';
export type Captain = {
  name: string;
  thread: string;
  charter: string | null;
  status: Status;
  model: string | null;
  failure: { code: string; message: string } | null;
  updatedAt: string | null;
  openAsks: number;
  needsYou?: boolean;
  ask?: { key: string; kind: string };
  askText?: string;
  awaitingCi: number;
  queued: boolean;
  lastMovementAt: string | null;
  openCharterWork: number;
  nextLane: string | null;
};
export type Snapshot = { now: string; captains: Captain[] };
export type Entry = {
  key: string;
  runs: number;
  tries: number;
  lastTryAt: string | null;
  alerted: boolean;
};
export type State = {
  captains: Record<string, Entry>;
  stalls: string[];
  breaker: { open: boolean; since: string | null };
  rollupDay: string | null;
};
export type Kind =
  | 'none'
  | 'model_unavailable'
  | 'gateway_402'
  | 'blue_routine'
  | 'blue_tim_stop'
  | 'waiting_on_tim'
  | 'waiting_on_ci'
  | 'idle_with_work'
  | 'no_movement'
  | 'unknown';
export type Outcome =
  | 'ok'
  | 'stalled'
  | 'fixed'
  | 'steered'
  | 'alerted'
  | 'waiting_on_tim';
export type Action =
  | 'none'
  | 'retry'
  | 'steer'
  | 'alert'
  | 'factory_failure'
  | 'wait';
export type Decision = {
  captain: string;
  thread: string;
  charter: string | null;
  outcome: Outcome;
  kind: Kind;
  action: Action;
  reason: string;
  message: string | null;
  factoryFailure?: {
    fingerprint: string;
    detail: string;
    needsTim: boolean;
    severity: 'P0' | 'P1' | 'P2';
  };
  line: string;
};

export const BACKOFF_MINUTES = [1, 4, 15];
export const MAX_TRIES = 3;
export const RUNS_BEFORE_ALERT = 2;
export const NO_MOVEMENT_MS = 3 * 3600_000;
export const STEER_COOLDOWN_MS = 24 * 3600_000;
const BREAKER_STALLS = 3;
const BREAKER_WINDOW_MS = 30 * 60_000;
const MINUTE = 60_000;

const GATEWAY =
  /\b402\b|payment required|ai gateway|insufficient[_ ]credits|insufficient (?:credits|balance|funds)|out of credits|need Capy credits|none left|out of cloud machine time|add credits or pick a plan to resume/i;
const TRANSIENT =
  /doesn'?t serve this model|model (?:is )?not supported|not supported when using codex|model[^.]{0,40}\b(?:not available|unavailable)|model_not_found|overloaded|rate[ -]?limit|too many requests|temporarily unavailable|service unavailable|\b(?:429|503)\b/i;

export function classify(failure: Captain['failure']): Kind {
  if (!failure) return 'none';
  const text = `${failure.code} ${failure.message}`;
  if (GATEWAY.test(text)) return 'gateway_402';
  if (TRANSIENT.test(text)) return 'model_unavailable';
  return 'unknown';
}

export function emptyState(): State {
  return {
    captains: {},
    stalls: [],
    breaker: { open: false, since: null },
    rollupDay: null,
  };
}

function laDay(iso: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
  }).format(new Date(iso));
}

function retryText(c: Captain, attempt: number) {
  return `Watchdog retry ${attempt}/${MAX_TRIES}: your last run stopped on a transient model error (${c.failure?.code}). Resume where you left off on your current model. Do not switch models or use paid fallback.`;
}

function steerText(c: Captain) {
  return `Watchdog steer: you are idle with ${c.openCharterWork} open item(s) on ${c.charter} and no question waiting on Tim. Next lane: ${c.nextLane ?? 'the highest-priority open item on your charter'}. Pick it up, or post the blocker on ${c.charter}.`;
}

function blueSignals(c: Captain): Parameters<typeof classifyBlueNote>[0] {
  return {
    needsYou: c.needsYou,
    status: c.status,
    askKind: c.ask?.kind,
    failureText: c.failure ? `${c.failure.code} ${c.failure.message}` : '',
    askText: c.askText,
  };
}

function handleBlueNote(
  c: Captain,
  classification: BlueClassification,
  nowIso: string,
  push: (
    outcome: Outcome,
    kind: Kind,
    action: Action,
    reason: string,
    message?: string | null,
    factoryFailure?: Decision['factoryFailure']
  ) => void,
  episode: (key: string) => Entry
) {
  if (classification.bucket === 'none') return false;
  if (classification.bucket === 'routine') {
    const entry = episode(`blue:routine:${c.ask?.key ?? classification.kind}`);
    if (entry.tries >= MAX_BLUE_AUTO_STEERS) {
      push(
        'stalled',
        'blue_routine',
        'wait',
        `${classification.summary}; ${MAX_BLUE_AUTO_STEERS} auto-steers already sent`
      );
      return true;
    }
    entry.tries += 1;
    entry.lastTryAt = nowIso;
    push(
      'steered',
      'blue_routine',
      'steer',
      `blue-note routine (${classification.kind}): ${classification.summary}`,
      blueNoteSteerMessage(c.thread, classification)
    );
    return true;
  }
  const entry = episode(`blue:stop:${c.ask?.key ?? classification.kind}`);
  if (entry.alerted) {
    push(
      'waiting_on_tim',
      'blue_tim_stop',
      'wait',
      `${classification.summary}; Tim Stop already filed`
    );
    return true;
  }
  entry.alerted = true;
  const fingerprint = factoryFailureFingerprint(c.thread, c.ask?.key ?? null);
  push(
    'alerted',
    'blue_tim_stop',
    'factory_failure',
    `Tim Stop (${classification.kind}): ${classification.summary}`,
    null,
    {
      fingerprint,
      detail: [
        classification.summary,
        c.askText ? `Ask: ${c.askText.slice(0, 500)}` : null,
        c.charter ? `Charter: ${c.charter}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
      needsTim: classification.needsTim,
      severity: classification.kind === 'paid_credits' ? 'P0' : 'P1',
    }
  );
  return true;
}

export function decide(
  snapshot: Snapshot,
  previous: State
): {
  decisions: Decision[];
  state: State;
  breakerTripped: boolean;
  rollup: boolean;
} {
  const now = Date.parse(snapshot.now);
  const state: State = structuredClone(previous);
  const decisions: Decision[] = [];
  const stallAt = (s: string) => Date.parse(s.slice(s.indexOf('@') + 1));

  for (const c of snapshot.captains) {
    if (c.status !== 'failed') continue;
    const stall = `${c.thread}@${c.updatedAt ?? snapshot.now}`;
    if (!state.stalls.includes(stall)) state.stalls.push(stall);
  }
  state.stalls = state.stalls.filter(s => now - stallAt(s) < 24 * 3600_000);
  const recent = state.stalls.filter(
    s => now - stallAt(s) <= BREAKER_WINDOW_MS
  );
  let breakerTripped = false;
  if (state.breaker.open && recent.length < BREAKER_STALLS)
    state.breaker = { open: false, since: null };
  if (!state.breaker.open && recent.length >= BREAKER_STALLS) {
    state.breaker = { open: true, since: snapshot.now };
    breakerTripped = true;
  }

  for (const c of snapshot.captains) {
    const prior = state.captains[c.thread];
    const push = (
      outcome: Outcome,
      kind: Kind,
      action: Action,
      reason: string,
      message: string | null = null,
      factoryFailure?: Decision['factoryFailure']
    ) =>
      decisions.push({
        captain: c.name,
        thread: c.thread,
        charter: c.charter,
        outcome,
        kind,
        action,
        reason,
        message,
        ...(factoryFailure ? { factoryFailure } : {}),
        line: `${c.name} (${c.thread}): ${outcome} — ${reason}`,
      });
    const healthy = (kind: Kind, reason: string) => {
      delete state.captains[c.thread];
      push('ok', kind, 'none', reason);
    };
    const episode = (key: string): Entry => {
      const entry: Entry =
        prior?.key === key
          ? { ...prior, runs: prior.runs + 1 }
          : { key, runs: 1, tries: 0, lastTryAt: null, alerted: false };
      state.captains[c.thread] = entry;
      return entry;
    };
    const overdue = (entry: Entry) => entry.runs > RUNS_BEFORE_ALERT;
    const escalate = (entry: Entry, kind: Kind, reason: string) => {
      if (entry.alerted)
        return push('stalled', kind, 'wait', `${reason}; alert already filed`);
      entry.alerted = true;
      push('alerted', kind, 'alert', reason);
    };

    if (c.status === 'missing' || c.status === 'archived') {
      const entry = episode(c.status);
      const reason = `captain thread ${c.status}`;
      if (overdue(entry)) escalate(entry, 'unknown', reason);
      else push('stalled', 'unknown', 'none', reason);
      continue;
    }

    if (c.status === 'failed') {
      const kind = classify(c.failure);
      const entry = episode('failed');
      const error = (c.failure?.message ?? 'no failure message').slice(0, 160);
      if (kind === 'gateway_402') {
        escalate(
          entry,
          kind,
          `gateway or credit error, no retry by rule: ${error}`
        );
        continue;
      }
      if (kind !== 'model_unavailable') {
        if (overdue(entry))
          escalate(entry, kind, `unclassified failure left alone: ${error}`);
        else
          push(
            'stalled',
            kind,
            'none',
            `unclassified failure left alone: ${error}`
          );
        continue;
      }
      if (overdue(entry) || entry.tries >= MAX_TRIES) {
        escalate(
          entry,
          kind,
          `${entry.tries} retr${entry.tries === 1 ? 'y' : 'ies'} over ${entry.runs - 1} run(s) did not recover: ${error}`
        );
        continue;
      }
      if (state.breaker.open) {
        push(
          'stalled',
          kind,
          'wait',
          `breaker open since ${state.breaker.since} (${recent.length} stalls in 30 min); retry held`
        );
        continue;
      }
      const wait =
        entry.tries > 0 ? BACKOFF_MINUTES[entry.tries - 1] * MINUTE : 0;
      if (entry.lastTryAt && now - Date.parse(entry.lastTryAt) < wait) {
        push(
          'stalled',
          kind,
          'wait',
          `retry ${entry.tries} sent at ${entry.lastTryAt}; backing off`
        );
        continue;
      }
      entry.tries++;
      entry.lastTryAt = snapshot.now;
      push(
        'fixed',
        kind,
        'retry',
        `transient model error, retry ${entry.tries}/${MAX_TRIES} on ${c.model ?? 'its pinned model'}`,
        retryText(c, entry.tries)
      );
      continue;
    }

    if (c.status === 'waiting' || c.openAsks > 0 || c.needsYou) {
      const substantive =
        Boolean(c.needsYou) ||
        Boolean(c.ask?.kind) ||
        Boolean(c.askText?.trim());
      if (!substantive) {
        healthy('waiting_on_tim', `waiting on Tim (${c.openAsks} open ask(s))`);
        continue;
      }
      const classification = classifyBlueNote(blueSignals(c));
      if (handleBlueNote(c, classification, snapshot.now, push, episode))
        continue;
      healthy('waiting_on_tim', `waiting on Tim (${c.openAsks} open ask(s))`);
      continue;
    }
    if (c.awaitingCi > 0) {
      healthy('waiting_on_ci', `waiting on CI for ${c.awaitingCi} PR head(s)`);
      continue;
    }
    if (c.queued) {
      healthy('none', 'queued behind a busy seat; starts on its own');
      continue;
    }

    if (c.status === 'idle') {
      if (c.openCharterWork === 0) {
        healthy(
          'none',
          c.charter
            ? `idle, no open work on ${c.charter}`
            : 'idle, no charter work tracked'
        );
        continue;
      }
      const entry = episode('idle');
      const steeredAt = entry.lastTryAt ? Date.parse(entry.lastTryAt) : null;
      const moved = c.lastMovementAt ? Date.parse(c.lastMovementAt) : 0;
      if (steeredAt === null || now - steeredAt >= STEER_COOLDOWN_MS) {
        Object.assign(entry, {
          runs: 1,
          tries: 1,
          lastTryAt: snapshot.now,
          alerted: false,
        });
        push(
          'steered',
          'idle_with_work',
          'steer',
          `idle with ${c.openCharterWork} open item(s); steered to ${c.nextLane ?? 'top charter item'}`,
          steerText(c)
        );
      } else if (moved > steeredAt) {
        entry.runs = 1;
        push(
          'ok',
          'idle_with_work',
          'none',
          `answered the steer at ${c.lastMovementAt}; next steer after 24h`
        );
      } else if (overdue(entry))
        escalate(
          entry,
          'idle_with_work',
          `steer at ${entry.lastTryAt} did not restart work`
        );
      else
        push(
          'stalled',
          'idle_with_work',
          'wait',
          `steered at ${entry.lastTryAt}; waiting for movement`
        );
      continue;
    }

    const last = c.lastMovementAt ? Date.parse(c.lastMovementAt) : 0;
    if (now - last <= NO_MOVEMENT_MS) {
      healthy('none', `working, last movement ${c.lastMovementAt}`);
      continue;
    }
    const entry = episode('no_movement');
    const reason = `working with no commit, PR or Linear movement since ${c.lastMovementAt ?? 'never'}`;
    if (overdue(entry)) escalate(entry, 'no_movement', reason);
    else push('stalled', 'no_movement', 'none', `${reason}; never interrupted`);
  }

  const day = laDay(snapshot.now);
  const rollup = state.rollupDay !== null && state.rollupDay !== day;
  state.rollupDay = day;
  return { decisions, state, breakerTripped, rollup };
}

export function stateDir(env = process.env) {
  if (env.CAPTAIN_WATCHDOG_DIR) return env.CAPTAIN_WATCHDOG_DIR;
  const drive = join(homedir(), '.capy', 'drive');
  const automation = existsSync(drive)
    ? readdirSync(drive).find(d => d.startsWith('automation-'))
    : undefined;
  return automation
    ? join(drive, automation, 'captain-watchdog')
    : join(homedir(), '.capy', 'work', 'captain-watchdog');
}

if (import.meta.main) {
  const [snapshotPath] = process.argv.slice(2);
  if (!snapshotPath) {
    console.error(
      'Usage: node scripts/ovie-factory/captain-watchdog.mts <snapshot.json>'
    );
    process.exit(2);
  }
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  const statePath = join(dir, 'state.json');
  const previous: State = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : emptyState();
  const snapshot: Snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const result = decide(snapshot, previous);
  writeFileSync(statePath, `${JSON.stringify(result.state, null, 2)}\n`);
  for (const d of result.decisions)
    appendFileSync(
      join(dir, 'log.jsonl'),
      `${JSON.stringify({ at: snapshot.now, ...d, model: snapshot.captains.find(c => c.thread === d.thread)?.model, error: snapshot.captains.find(c => c.thread === d.thread)?.failure?.message ?? null, try: result.state.captains[d.thread]?.tries ?? 0, run: result.state.captains[d.thread]?.runs ?? 0 })}\n`
    );
  console.log(JSON.stringify({ dir, ...result }, null, 2));
}
