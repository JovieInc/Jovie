/**
 * When a Linear initiative may get its own Capy captain, and when that captain
 * is finished. A model reads and builds; this file decides. Rules and tiers:
 * initiative-gate.md. `admit` and `review` do no I/O: callers pass the facts in
 * and act on the answer. `prove` runs the Check and reviews it in one step.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import defaults from './initiative-gate.json' with { type: 'json' };

export type Limits = typeof defaults;
/**
 * One run of the initiative's own check. Exit 0 is met, 1 is not met, anything
 * else is broken. `check` is the git blob id of the check that ran.
 */
export type Proof = {
  exit: number;
  sha: string;
  at: string;
  model: string;
  check?: string;
};
export type Initiative = {
  id: string;
  status: string;
  content: string;
  targetDate: string | null;
  madeByCaptain?: boolean;
  proofs?: Proof[];
};
export type Running = {
  id: string;
  owns: string[];
  startedAt: string;
};
export type Captain = {
  model: string;
  startedAt: string;
  lastMovementAt: string;
  nudged: boolean;
  failedAttempts: number;
  chargedDollars: number;
};
export type Verdict = {
  action:
    | 'start'
    | 'wait'
    | 'refuse'
    | 'continue'
    | 'nudge'
    | 'close'
    | 'return';
  reasons: string[];
};

const SECTIONS = ['Outcome', 'Check', 'Baseline', 'Target', 'Owns', 'Never'];
const HOUR = 3600_000;

export function contract(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of content.split(/^## +/m).slice(1)) {
    const end = part.indexOf('\n');
    const name = (end < 0 ? part : part.slice(0, end)).trim();
    if (SECTIONS.includes(name) && end >= 0) out[name] = part.slice(end).trim();
  }
  return out;
}

export function command(check = ''): string | null {
  const text =
    /```\w*\n([\s\S]*?)```/.exec(check)?.[1] ?? /`([^`]+)`/.exec(check)?.[1];
  const line = text?.trim() ?? '';
  return line && !line.includes('\n') ? line : null;
}

export function owns(section = ''): string[] {
  return [...section.matchAll(/`([^`]+)`/g)].map(m => m[1].replace(/\*+$/, ''));
}

const overlap = (a: string[], b: string[]) =>
  a.some(x => b.some(y => x.startsWith(y) || y.startsWith(x)));

/** Model family, so the checker is never the builder's own kind. */
export function family(model: string): string {
  if (/claude|opus|sonnet|haiku|fable/i.test(model)) return 'anthropic';
  if (/gpt|openai|sol|astra|luna|terra|codex/i.test(model)) return 'openai';
  if (/grok|xai/i.test(model)) return 'xai';
  if (/gemini|google|neon/i.test(model)) return 'google';
  return model.toLowerCase();
}

export function admit(
  it: Initiative,
  running: Running[],
  now: string,
  limits: Limits = defaults
): Verdict {
  const at = Date.parse(now);
  const parts = contract(it.content);
  const reasons = SECTIONS.filter(s => !parts[s]).map(s => `missing: ${s}`);
  if (it.status !== 'Active')
    reasons.push(`status is ${it.status}, not Active`);
  if (it.madeByCaptain) reasons.push('made by a captain');
  if (parts.Check && !command(parts.Check))
    reasons.push('Check is not one command');
  if (parts.Target && !/\d/.test(parts.Target))
    reasons.push('Target has no number');
  const mine = owns(parts.Owns);
  if (parts.Owns && !mine.length) reasons.push('Owns names no path');
  // A target date is a whole day, so it runs out at the end of that day, UTC.
  const due = it.targetDate
    ? Date.parse(it.targetDate) + 24 * HOUR
    : Number.NaN;
  if (Number.isNaN(due)) reasons.push('no target date');
  else if (due <= at) reasons.push('target date has passed');
  else if (due > at + (limits.maxDays + 1) * 24 * HOUR)
    reasons.push(`target date is more than ${limits.maxDays} day(s) out`);
  const first = it.proofs?.at(-1);
  if (!first) reasons.push('Check has not been run');
  else if (first.exit === 0) reasons.push('Check already passes');
  else if (first.exit !== 1)
    reasons.push(`Check is broken (exit ${first.exit})`);
  else if (!first.check) reasons.push('Check version not recorded');
  if (reasons.length) return { action: 'refuse', reasons };

  if (running.some(r => r.id === it.id))
    return { action: 'refuse', reasons: ['already has a captain'] };
  const clash = running.filter(r => overlap(mine, r.owns)).map(r => r.id);
  if (clash.length)
    return {
      action: 'wait',
      reasons: [`shares paths with ${clash.join(', ')}`],
    };
  if (running.length >= limits.maxRunning)
    return {
      action: 'wait',
      reasons: [`${running.length} running, cap ${limits.maxRunning}`],
    };
  const today = running.filter(r => at - Date.parse(r.startedAt) < 24 * HOUR);
  if (today.length >= limits.maxStartsPerDay)
    return { action: 'wait', reasons: [`${today.length} started today`] };
  return { action: 'start', reasons: [] };
}

export function review(
  it: Initiative,
  captain: Captain,
  now: string,
  limits: Limits = defaults
): Verdict {
  const at = Date.parse(now);
  const byTime = [...(it.proofs ?? [])].sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at)
  );
  // The check is frozen as it was before the captain started, so editing it
  // can't produce a pass.
  const start = Date.parse(captain.startedAt);
  const frozen = byTime.find(p => Date.parse(p.at) <= start)?.check;
  // Only proof from another model family, taken after the captain started.
  const proofs = byTime.filter(
    p => family(p.model) !== family(captain.model) && Date.parse(p.at) > start
  );
  const lastRed = proofs.map(p => p.exit !== 0).lastIndexOf(true);
  const green = proofs.slice(lastRed + 1);
  const held =
    green.length > 1 &&
    Date.parse(green.at(-1)!.at) - Date.parse(green[0].at) >=
      limits.proofGapMinutes * 60_000;
  // Money comes first: a met outcome doesn't excuse a charge.
  if (captain.chargedDollars > 0)
    return {
      action: 'return',
      reasons: [`charged $${captain.chargedDollars}`],
    };
  // No later pass can count, so end now instead of idling until the deadline.
  if (proofs.some(p => p.check !== frozen))
    return { action: 'return', reasons: ['Check changed after the start'] };
  if (held) return { action: 'close', reasons: [] };
  if (it.targetDate && at >= Date.parse(it.targetDate) + 24 * HOUR)
    return { action: 'return', reasons: ['target date passed'] };
  if (captain.failedAttempts >= limits.maxFailedAttempts)
    return {
      action: 'return',
      reasons: [`${captain.failedAttempts} failed attempts`],
    };
  if (at - Date.parse(captain.lastMovementAt) >= limits.stallHours * HOUR)
    return captain.nudged
      ? { action: 'return', reasons: ['still stalled after a nudge'] }
      : {
          action: 'nudge',
          reasons: [`no movement for ${limits.stallHours} h`],
        };
  return { action: 'continue', reasons: [] };
}

/** Runs the initiative's Check here and records what ran, on which commit. */
export function prove(it: Initiative, model: string, cwd: string): Proof {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const [bin, ...args] = (command(contract(it.content).Check) ?? '').split(
    /\s+/
  );
  const file = args.find(arg => git('ls-files', '--', arg) === arg);
  if (!file) throw new Error('Check names no file in the repo');
  const run = spawnSync(bin, args, { cwd, stdio: ['ignore', 2, 2] });
  return {
    exit: run.status ?? 127,
    sha: git('rev-parse', 'HEAD'),
    at: new Date().toISOString(),
    model,
    check: git('hash-object', file),
  };
}

// node scripts/ovie-factory/initiative-gate.mts admit|review|prove < facts.json
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const facts = JSON.parse(readFileSync(0, 'utf8'));
  const verb = process.argv[2];
  if (verb === 'admit')
    console.log(
      JSON.stringify(admit(facts.initiative, facts.running, facts.now))
    );
  else if (verb === 'review')
    console.log(
      JSON.stringify(review(facts.initiative, facts.captain, facts.now))
    );
  else if (verb === 'prove') {
    // A proof always comes with its verdict, so none can sit unread.
    const proof = prove(facts.initiative, facts.model, process.cwd());
    const proofs = [...(facts.initiative.proofs ?? []), proof];
    const verdict = facts.captain
      ? review({ ...facts.initiative, proofs }, facts.captain, proof.at)
      : admit({ ...facts.initiative, proofs }, facts.running ?? [], proof.at);
    console.log(JSON.stringify({ proof, ...verdict }));
  } else
    throw new Error(
      'Usage: initiative-gate.mts admit|review|prove < facts.json'
    );
}
