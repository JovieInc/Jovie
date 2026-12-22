// controller: autoresearch goal loops as code (JOV-17529). Reads canon/autoresearch-loops.json and runs one
//   session per loop: evaluate on main, propose, re-evaluate, keep or reset, hidden check, plateau counter.
//   The only model call is the patch proposal, run through $GOAL_LOOP_PROPOSE (for example a codex exec line).
//   ledger=$GOAL_LOOP_LEDGER or <LANES_STATE>/runs/goal-loops.jsonl (jovie-goal-loop/v1)
//   wake=`tick` diffs main since the last tick and wakes every loop whose wakeOn paths changed
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const SCHEMA = 'jovie-goal-loop/v1';
const ROOT = resolve(import.meta.dirname, '../..');

export type Controller = {
  evaluate: string;
  hidden: string;
  objective: string;
  direction: 'up' | 'down';
  noRegress: string[];
  zero: string[];
  noise: number;
};
export type Loop = {
  id: string;
  rank: number;
  status: 'active' | 'deferred' | string;
  editable?: string[];
  frozen?: string[];
  wakeOn?: string[];
  controller?: Controller;
};
export type Config = {
  caps: { plateauNights: number; sessionsPerLoopPerNight: number };
  loops: Loop[];
};
export type Scores = Record<string, unknown>;
export type Verdict = { keep: boolean; reason: string; delta: number | null };
export type Attempt = {
  attempt: number;
  verdict: 'keep' | 'reset';
  reason: string;
  delta: number | null;
};
export type Row =
  | { type: 'wake'; loop: string; at: string; paths: string[] }
  | { type: 'tick'; at: string; sha: string }
  | {
      type: 'session';
      loop: string;
      at: string;
      night: string;
      baseSha: string;
      attempts: Attempt[];
      kept: number;
      hidden: 'not_run' | 'held' | 'fell';
      gain: boolean;
      headSha: string | null;
    };

export function loadConfig(
  path = join(ROOT, 'canon/autoresearch-loops.json')
): Config {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function pick(scores: unknown, path: string): [string, number][] {
  const walk = (
    node: unknown,
    parts: string[],
    at: string[]
  ): [string, number][] => {
    if (!parts.length)
      return typeof node === 'number' ? [[at.join('.'), node]] : [];
    if (node === null || typeof node !== 'object') return [];
    const [head, ...rest] = parts;
    const keys = head === '*' ? Object.keys(node).sort() : [head];
    return keys.flatMap(k =>
      walk((node as Record<string, unknown>)[k], rest, [...at, k])
    );
  };
  return walk(scores, path.split('.'), []);
}

export function verdict(
  before: Scores,
  after: Scores,
  spec: Controller
): Verdict {
  for (const path of spec.zero)
    for (const [name, value] of pick(after, path))
      if (value !== 0)
        return {
          keep: false,
          reason: `${name} is ${value}, must stay 0`,
          delta: null,
        };
  const prior = new Map(
    spec.noRegress.flatMap(p =>
      pick(before, p.replace(/^-/, '')).map(
        ([n, v]) => [n, { v, lower: p.startsWith('-') }] as const
      )
    )
  );
  for (const path of spec.noRegress)
    for (const [name, value] of pick(after, path.replace(/^-/, ''))) {
      const was = prior.get(name);
      if (!was) continue;
      if (was.lower ? value > was.v : value < was.v)
        return {
          keep: false,
          reason: `${name} fell from ${was.v} to ${value}`,
          delta: null,
        };
    }
  const [[, a] = ['', Number.NaN]] = pick(before, spec.objective);
  const [[, b] = ['', Number.NaN]] = pick(after, spec.objective);
  if (Number.isNaN(a) || Number.isNaN(b))
    return {
      keep: false,
      reason: `objective ${spec.objective} missing`,
      delta: null,
    };
  const delta = Number((spec.direction === 'up' ? b - a : a - b).toFixed(6));
  if (delta > spec.noise)
    return { keep: true, reason: `${spec.objective} ${a} -> ${b}`, delta };
  return {
    keep: false,
    reason: `${spec.objective} ${a} -> ${b}, no gain above noise ${spec.noise}`,
    delta,
  };
}

const under = (path: string, prefixes: string[] = []) =>
  prefixes.some(p =>
    p.endsWith('/')
      ? path.startsWith(p)
      : path === p || path.startsWith(`${p}/`)
  );

export function scope(loop: Loop, changed: string[]): string | null {
  if (!changed.length) return 'proposal changed nothing';
  const frozen = changed.filter(p => under(p, loop.frozen));
  if (frozen.length) return `touched frozen path ${frozen[0]}`;
  const outside = changed.filter(p => !under(p, loop.editable));
  if (outside.length) return `touched ${outside[0]} outside editable`;
  return null;
}

export function woken(config: Config, changed: string[]): string[] {
  return config.loops
    .filter(l => l.status === 'active' && changed.some(p => under(p, l.wakeOn)))
    .map(l => l.id);
}

export function laNight(iso: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
  }).format(new Date(iso));
}

export function status(config: Config, loop: Loop, rows: Row[], now: string) {
  if (loop.status !== 'active')
    return { runnable: false, reason: `loop is ${loop.status}` };
  if (!loop.controller)
    return { runnable: false, reason: 'no machine-readable controller block' };
  const sessions = rows.filter(
    (r): r is Extract<Row, { type: 'session' }> =>
      r.type === 'session' && r.loop === loop.id
  );
  const tonight = sessions.filter(s => s.night === laNight(now)).length;
  if (tonight >= config.caps.sessionsPerLoopPerNight)
    return {
      runnable: false,
      reason: `${tonight} session(s) already ran tonight`,
    };
  const nights = [...new Set(sessions.map(s => s.night))].sort();
  let dry = 0;
  for (const night of nights.reverse()) {
    if (sessions.some(s => s.night === night && s.gain)) break;
    dry++;
  }
  const lastSession = sessions.at(-1)?.at ?? '';
  const wake = rows.find(
    r => r.type === 'wake' && r.loop === loop.id && r.at > lastSession
  );
  if (dry >= config.caps.plateauNights && !wake)
    return {
      runnable: false,
      reason: `paused: ${dry} night(s) with no kept gain on the hidden set; waits for a wakeOn change`,
    };
  return {
    runnable: true,
    reason: wake
      ? `woken by ${(wake as { paths: string[] }).paths[0]}`
      : `${dry} dry night(s)`,
  };
}

export type Deps = {
  evaluate(cmd: string): Scores;
  propose(loop: Loop, history: Attempt[]): void;
  changed(): string[];
  reset(): void;
  commit(message: string): string;
  head(): string;
  resetTo(sha: string): void;
  now(): string;
};

export function session(
  loop: Loop,
  attempts: number,
  deps: Deps
): Extract<Row, { type: 'session' }> {
  const spec = loop.controller;
  if (!spec) throw new Error(`${loop.id} has no controller block`);
  const at = deps.now();
  const baseSha = deps.head();
  let best = deps.evaluate(spec.evaluate);
  const hiddenBefore = deps.evaluate(spec.hidden);
  const log: Attempt[] = [];
  for (let i = 1; i <= attempts; i++) {
    deps.propose(loop, log);
    const outOfScope = scope(loop, deps.changed());
    if (outOfScope) {
      deps.reset();
      log.push({
        attempt: i,
        verdict: 'reset',
        reason: outOfScope,
        delta: null,
      });
      continue;
    }
    const after = deps.evaluate(spec.evaluate);
    const v = verdict(best, after, spec);
    if (v.keep) {
      deps.commit(`autoresearch(${loop.id}): ${v.reason}`);
      best = after;
    } else deps.reset();
    log.push({
      attempt: i,
      verdict: v.keep ? 'keep' : 'reset',
      reason: v.reason,
      delta: v.delta,
    });
  }
  const kept = log.filter(a => a.verdict === 'keep').length;
  let hidden: 'not_run' | 'held' | 'fell' = 'not_run';
  if (kept) {
    const h = verdict(hiddenBefore, deps.evaluate(spec.hidden), {
      ...spec,
      noise: -1e-9,
    });
    hidden = h.keep ? 'held' : 'fell';
    if (!h.keep) deps.resetTo(baseSha);
  }
  return {
    type: 'session',
    loop: loop.id,
    at,
    night: laNight(at),
    baseSha,
    attempts: log,
    kept,
    hidden,
    gain: hidden === 'held',
    headSha: hidden === 'held' ? deps.head() : null,
  };
}

export function ledgerPath(env = process.env) {
  if (env.GOAL_LOOP_LEDGER) return env.GOAL_LOOP_LEDGER;
  return join(
    env.LANES_STATE ?? join(homedir(), '.local', 'state', 'jovie-lanes'),
    'runs',
    'goal-loops.jsonl'
  );
}

export function readRows(path: string): Row[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap(line => {
      try {
        const row = JSON.parse(line);
        return row.schema === SCHEMA ? [row.row as Row] : [];
      } catch {
        return [];
      }
    });
}

export function append(path: string, row: Row) {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify({ schema: SCHEMA, row })}\n`);
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

export function evaluateIn(cwd: string, cmd: string): Scores {
  const run = spawnSync('bash', ['-c', cmd], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  });
  const line = run.stdout.trim().split('\n').at(-1) ?? '';
  try {
    return JSON.parse(line);
  } catch {
    throw new Error(`evaluate printed no JSON (exit ${run.status}): ${cmd}`);
  }
}

function gitDeps(cwd: string): Deps {
  return {
    evaluate: cmd => evaluateIn(cwd, cmd),
    propose(loop, history) {
      const cmd = process.env.GOAL_LOOP_PROPOSE;
      if (!cmd)
        throw new Error(
          'Set GOAL_LOOP_PROPOSE to the proposal command (the one model step)'
        );
      const brief = join(
        mkdtempSync(join(tmpdir(), 'goal-loop-')),
        'brief.json'
      );
      writeFileSync(
        brief,
        JSON.stringify({
          loop: {
            ...loop,
            controller: {
              objective: loop.controller?.objective,
              direction: loop.controller?.direction,
            },
          },
          history,
        })
      );
      spawnSync('bash', ['-c', cmd], {
        cwd,
        stdio: 'inherit',
        env: { ...process.env, GOAL_LOOP_ID: loop.id, GOAL_LOOP_BRIEF: brief },
      });
    },
    changed: () =>
      git(cwd, 'status', '--porcelain', '--untracked-files=all')
        .split('\n')
        .filter(Boolean)
        .map(l => l.slice(3)),
    reset() {
      git(cwd, 'checkout', '--', '.');
      git(cwd, 'clean', '-fdq');
    },
    commit(message) {
      git(cwd, 'add', '-A');
      git(cwd, 'commit', '-qm', message);
      return git(cwd, 'rev-parse', 'HEAD');
    },
    head: () => git(cwd, 'rev-parse', 'HEAD'),
    resetTo: sha => git(cwd, 'reset', '--hard', '-q', sha),
    now: () => new Date().toISOString(),
  };
}

function linkDeps(tree: string) {
  for (const dir of ['node_modules', 'apps/web/node_modules']) {
    const source = join(ROOT, dir);
    if (existsSync(source) && !existsSync(join(tree, dir)))
      symlinkSync(source, join(tree, dir));
  }
}

export function replay(loop: Loop, since: string, until: string) {
  const spec = loop.controller;
  if (!spec) throw new Error(`${loop.id} has no controller block`);
  const shas = git(
    ROOT,
    'log',
    '--first-parent',
    '--format=%H',
    `--since=${since}`,
    `--until=${until}`,
    'origin/main',
    '--',
    ...(loop.editable ?? [])
  )
    .split('\n')
    .filter(Boolean)
    .reverse();
  const tree = mkdtempSync(join(tmpdir(), 'goal-loop-replay-'));
  git(ROOT, 'worktree', 'add', '-q', '--detach', tree, 'origin/main');
  linkDeps(tree);
  try {
    return shas.map(sha => {
      git(tree, 'checkout', '-q', `${sha}^`);
      const before = evaluateIn(tree, spec.evaluate);
      git(tree, 'checkout', '-q', sha);
      const changed = git(tree, 'diff', '--name-only', `${sha}^`, sha)
        .split('\n')
        .filter(Boolean);
      const after = evaluateIn(tree, spec.evaluate);
      const v = verdict(before, after, spec);
      return {
        sha: sha.slice(0, 10),
        subject: git(tree, 'log', '-1', '--format=%s', sha),
        outsideEditable: scope(loop, changed),
        ...v,
      };
    });
  } finally {
    git(ROOT, 'worktree', 'remove', '--force', tree);
    rmSync(tree, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const flag = (name: string) =>
    args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const config = loadConfig();
  const path = ledgerPath();
  const now = new Date().toISOString();
  if (command === 'status') {
    const rows = readRows(path);
    for (const loop of config.loops)
      console.log(
        `${loop.id}: ${JSON.stringify(status(config, loop, rows, now))}`
      );
  } else if (command === 'tick') {
    const rows = readRows(path);
    const head = git(ROOT, 'rev-parse', 'origin/main');
    const last = rows.filter(r => r.type === 'tick').at(-1) as
      | { sha: string }
      | undefined;
    if (last && last.sha !== head) {
      const changed = git(ROOT, 'diff', '--name-only', last.sha, head)
        .split('\n')
        .filter(Boolean);
      for (const id of woken(config, changed)) {
        const loop = config.loops.find(l => l.id === id) as Loop;
        const row: Row = {
          type: 'wake',
          loop: id,
          at: now,
          paths: changed.filter(p => under(p, loop.wakeOn)).slice(0, 20),
        };
        append(path, row);
        console.log(`woke ${id}: ${row.paths[0]}`);
      }
    }
    append(path, { type: 'tick', at: now, sha: head });
  } else if (command === 'run' && flag('loop')) {
    const loop = config.loops.find(l => l.id === flag('loop'));
    if (!loop) throw new Error(`unknown loop ${flag('loop')}`);
    const gate = status(config, loop, readRows(path), now);
    if (!gate.runnable) {
      console.log(`${loop.id}: skipped, ${gate.reason}`);
    } else {
      const cwd = resolve(flag('worktree') ?? ROOT);
      const row = session(loop, Number(flag('attempts') ?? 5), gitDeps(cwd));
      append(path, row);
      console.log(JSON.stringify(row, null, 2));
    }
  } else if (command === 'replay' && flag('loop') && flag('since')) {
    const loop = config.loops.find(l => l.id === flag('loop'));
    if (!loop) throw new Error(`unknown loop ${flag('loop')}`);
    console.log(
      JSON.stringify(
        replay(loop, flag('since') as string, flag('until') ?? now),
        null,
        2
      )
    );
  } else {
    console.error(
      'Usage: goal-loop.mts status | tick | run --loop=<id> [--attempts=N] [--worktree=<path>] | replay --loop=<id> --since=<date> [--until=<date>]'
    );
    process.exitCode = 2;
  }
}
