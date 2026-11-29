#!/usr/bin/env node
// Live skill evals with ablation (JOV-16167): run each task in a skill's case
// file through the agent twice, with the skill and without it, and grade both
// runs. A skill earns its place only if it passes and does better than no
// skill; a skill that scores the same or worse is a candidate to cut.
//
// Runs Claude Code headless and read-only (Skill, Read, Glob, Grep only), in a
// throwaway workspace: the repo is linked in, and for the ablation run every
// copy of the skill is left out. Repo hooks and settings are left out too, so a
// run reads and never installs or writes. It spends Claude usage, so it never
// runs on a PR: on demand, or weekly from skill-evals-live.yml.
//
//   node scripts/skill-evals/live.mjs --skill copywriting [--out receipt.json]
//   node scripts/skill-evals/live.mjs --all --max-runs 24 [--out receipt.json]
//
// --all refuses to start when its runs (two per task) would pass --max-runs, so
// a new task can never quietly grow the spend.
//
// Model: SKILL_EVAL_MODEL, default DEFAULT_MODEL, Claude Code's alias for the
// newest Fable model, so the eval tracks the latest release without a pin.
// The receipt records it.
// Binary: SKILL_EVAL_CLAUDE_BIN, default `claude`.

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from '../lib/child-process.mjs';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { loadCases } from './route.mjs';

export const RECEIPT_SCHEMA = 'jovie-skill-eval-receipt/v1';
export const DEFAULT_MODEL = 'fable';
const COPIED_ROOTS = new Set(['.agents', '.claude']);
// Hooks would run repo setup (installs, builds) inside an eval; settings carry
// them and permission grants. Skills and rules stay.
const LEFT_OUT = new Set([
  '.claude/hooks',
  '.claude/settings.json',
  '.claude/settings.local.json',
]);
const READ_ONLY_TOOLS = ['Skill', 'Read', 'Glob', 'Grep'];

/**
 * A workspace that links the repo in and, when `without` is set, leaves out
 * every copy of that skill. Returns its path; the caller removes it.
 * @param {{ root: string, without?: string[] }} options
 */
export function makeWorkspace({ root, without = [] }) {
  const dir = mkdtempSync(join(tmpdir(), 'skill-eval-'));
  const dropped = new Set([
    ...without.map(path => resolve(root, dirname(path))),
    ...[...LEFT_OUT].map(path => resolve(root, path)),
  ]);
  for (const entry of readdirSync(root)) {
    if (entry === '.git') continue;
    const from = resolve(root, entry);
    if (COPIED_ROOTS.has(entry)) {
      cpSync(from, join(dir, entry), {
        recursive: true,
        verbatimSymlinks: true,
        filter: source => !dropped.has(resolve(source)),
      });
    } else {
      symlinkSync(from, join(dir, entry));
    }
  }
  return dir;
}

/** Final text and invoked skills from Claude Code stream-json output. */
export function parseStream(stdout) {
  const skills = [];
  let text = '';
  for (const line of String(stdout).split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === 'result' && typeof event.result === 'string') {
      text = event.result;
    }
    for (const part of event.message?.content ?? []) {
      if (part.type === 'tool_use' && part.name === 'Skill') {
        skills.push(String(part.input?.skill ?? part.input?.command ?? ''));
      }
    }
  }
  return { text, skills };
}

/**
 * Grade one run. skillInvoked only applies when the skill was available.
 * @param {{ text: string, skills: string[] }} run
 * @param {Array<Record<string, any>>} expect
 * @param {{ skill: string, available: boolean }} context
 */
export function grade(run, expect, { skill, available }) {
  const checks = [];
  const lower = run.text.toLowerCase();
  for (const rule of expect) {
    if ('skillInvoked' in rule) {
      if (!available) continue;
      const used = run.skills.some(name => name.split(':').pop() === skill);
      checks.push({ rule, ok: used === rule.skillInvoked });
    } else if ('includes' in rule) {
      checks.push({ rule, ok: lower.includes(rule.includes.toLowerCase()) });
    } else if ('excludes' in rule) {
      checks.push({ rule, ok: !lower.includes(rule.excludes.toLowerCase()) });
    } else if ('regex' in rule) {
      checks.push({ rule, ok: new RegExp(rule.regex, 'i').test(run.text) });
    } else {
      throw new Error(`unknown expectation ${JSON.stringify(rule)}`);
    }
  }
  return { pass: checks.length > 0 && checks.every(c => c.ok), checks };
}

/** Run Claude Code headless and read-only in a workspace. */
export function runClaude({ cwd, prompt, model }) {
  const result = spawnSync(
    process.env.SKILL_EVAL_CLAUDE_BIN || 'claude',
    [
      '-p',
      prompt,
      '--model',
      model,
      '--output-format',
      'stream-json',
      '--verbose',
      '--max-turns',
      '12',
      '--allowedTools',
      READ_ONLY_TOOLS.join(','),
    ],
    { cwd, encoding: 'utf8', timeout: 10 * 60 * 1000 }
  );
  if (result.status !== 0) {
    throw new Error(
      `claude exited ${result.status}: ${String(result.stderr).slice(0, 400)}`
    );
  }
  return parseStream(result.stdout);
}

/**
 * Evaluate every task of one skill, with and without it.
 * @param {{ root?: string, skill: string, model?: string, run?: Function }} options
 */
export function evaluateSkill({
  root = process.cwd(),
  skill,
  model = DEFAULT_MODEL,
  run = runClaude,
}) {
  const entry = loadCases({ root }).find(c => c.skill === skill);
  if (!entry) throw new Error(`no case file for ${skill}`);
  const tasks = entry.tasks ?? [];
  if (tasks.length === 0) throw new Error(`${entry.file}: no tasks to run`);
  const catalog = collectCatalogVisibleSkills({ root });
  const paths = catalog.find(s => s.name === skill)?.paths;
  if (!paths) throw new Error(`no catalog skill named ${skill}`);
  const results = [];
  for (const task of tasks) {
    const row = { id: task.id };
    for (const variant of ['with', 'without']) {
      const available = variant === 'with';
      const cwd = makeWorkspace({ root, without: available ? [] : paths });
      try {
        const out = run({ cwd, prompt: task.prompt, model });
        row[variant] = grade(out, task.expect ?? [], { skill, available });
      } finally {
        rmSync(cwd, { recursive: true, force: true });
      }
    }
    results.push(row);
  }
  const rate = variant =>
    results.filter(r => r[variant].pass).length / results.length;
  const summary = { with: rate('with'), without: rate('without') };
  return {
    schema: RECEIPT_SCHEMA,
    skill,
    model,
    ranAt: new Date().toISOString(),
    summary: { ...summary, lift: summary.with - summary.without },
    results,
    verdict:
      summary.with < 1
        ? 'failing'
        : summary.with > summary.without
          ? 'earns-its-place'
          : 'no-lift',
  };
}

/**
 * Every skill with tasks and the runs they cost, refused past the cap.
 * @param {{ root?: string, maxRuns: number }} options
 */
export function planRuns({ root = process.cwd(), maxRuns }) {
  if (!Number.isInteger(maxRuns) || maxRuns < 1) {
    throw new Error('--max-runs must be a positive whole number');
  }
  const skills = loadCases({ root })
    .filter(entry => (entry.tasks ?? []).length > 0)
    .map(entry => ({ skill: entry.skill, runs: entry.tasks.length * 2 }));
  const runs = skills.reduce((sum, entry) => sum + entry.runs, 0);
  if (skills.length === 0) throw new Error('no case file has tasks to run');
  if (runs > maxRuns) {
    throw new Error(
      `${runs} runs planned across ${skills.length} skills, over --max-runs ${maxRuns}: raise the cap on purpose or trim tasks`
    );
  }
  return { skills: skills.map(entry => entry.skill), runs };
}

function main(argv) {
  const at = flag => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  const model = process.env.SKILL_EVAL_MODEL || DEFAULT_MODEL;
  let skills;
  if (argv.includes('--all')) {
    const plan = planRuns({ maxRuns: Number(at('--max-runs')) });
    console.log(
      `[skill-evals] ${plan.runs} runs across ${plan.skills.length} skills on ${model}`
    );
    skills = plan.skills;
  } else if (at('--skill')) {
    skills = [at('--skill')];
  } else {
    throw new Error(
      'usage: live.mjs --skill <name> | --all --max-runs <n> [--out file]'
    );
  }
  const receipts = skills.map(skill => evaluateSkill({ skill, model }));
  const out = at('--out');
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    const body = receipts.length === 1 ? receipts[0] : receipts;
    writeFileSync(out, `${JSON.stringify(body, null, 2)}\n`);
  }
  for (const { skill, summary, verdict } of receipts) {
    const line = `${skill}: with ${summary.with}, without ${summary.without}, ${verdict}`;
    if (verdict === 'earns-its-place') {
      console.log(`[skill-evals] ${line}`);
    } else {
      console.log(`::error title=skill eval ${skill}::${line}`);
      process.exitCode = 1;
    }
  }
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv.slice(2));
