#!/usr/bin/env node
// Live skill evals with ablation (JOV-16167): run each task in a skill's case
// file through the agent twice, with the skill and without it, and grade both
// runs. A skill earns its place only if it passes and does better than no
// skill; a skill that scores the same or worse is a candidate to cut.
//
// Runs Claude Code headless and read-only (Skill, Read, Glob, Grep only), in a
// throwaway workspace: the repo is linked in, and for the ablation run every
// copy of the skill is left out. It spends Claude usage, so it runs on demand,
// never on a PR:
//
//   node scripts/skill-evals/live.mjs --skill copywriting [--out receipt.json]
//
// Model: SKILL_EVAL_MODEL, default DEFAULT_MODEL. The receipt records it.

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
export const DEFAULT_MODEL = 'claude-fable-5-2';
const COPIED_ROOTS = new Set(['.agents', '.claude']);
const READ_ONLY_TOOLS = ['Skill', 'Read', 'Glob', 'Grep'];

/**
 * A workspace that links the repo in and, when `without` is set, leaves out
 * every copy of that skill. Returns its path; the caller removes it.
 * @param {{ root: string, without?: string[] }} options
 */
export function makeWorkspace({ root, without = [] }) {
  const dir = mkdtempSync(join(tmpdir(), 'skill-eval-'));
  const dropped = new Set(without.map(path => resolve(root, dirname(path))));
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
    'claude',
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

function main(argv) {
  const at = flag => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  const skill = at('--skill');
  if (!skill) throw new Error('usage: live.mjs --skill <name> [--out file]');
  const receipt = evaluateSkill({
    skill,
    model: process.env.SKILL_EVAL_MODEL || DEFAULT_MODEL,
  });
  const out = at('--out');
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, `${JSON.stringify(receipt, null, 2)}\n`);
  }
  const { summary, verdict } = receipt;
  console.log(
    `[skill-evals] ${skill}: with ${summary.with}, without ${summary.without}, ${verdict}`
  );
  if (verdict !== 'earns-its-place') process.exitCode = 1;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv.slice(2));
