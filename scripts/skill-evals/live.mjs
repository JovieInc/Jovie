#!/usr/bin/env node
// Live skill evals with ablation (JOV-16167): run each task in a skill's case
// file twice, with the skill's instructions and without them, and grade both
// answers. A skill earns its place only if it passes and does better than no
// skill; a skill that scores the same or worse is a candidate to cut.
//
// Calls go through the sanctioned eval route, routing.json caller `dev.evals`
// (the Workers AI relay on Cloudflare credits, WORKERS_AI_TOKEN), never a
// consumer subscription CLI (JOV-10091, scripts/subscription-cli-guard.mjs).
// The model sees the task, plus the skill's SKILL.md in the "with" run, and
// nothing else: no tools, files or memory. Whether an agent picks the right
// skill is the routing eval's job (route.mjs), so skillInvoked rules are left
// to it here. It spends relay credits, so it never runs on a PR: on demand, or
// weekly from skill-evals-live.yml.
//
//   node scripts/skill-evals/live.mjs --skill copywriting [--out receipt.json]
//   node scripts/skill-evals/live.mjs --all --max-runs 24 [--out receipt.json]
//
// --all refuses to start when its runs (two per task) would pass --max-runs, so
// a new task can never quietly grow the spend.
//
// Model: the dev.evals caller's first model; SKILL_EVAL_MODEL may pick another
// model that caller lists. The receipt records the model and the cost. Claude
// agents are who use these skills, so a run on any other model is a proxy:
// its receipt and every log line say so, and nobody should read it as a Claude
// result. Move to a pinned latest Claude model once an approved route runs one
// on credits already bought.
// api-budget: cloudflare-api 24/hr - weekly with/without skill ablation, at most 24 relay calls per run

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { callRelay, routeFor, usdFor } from '../output-quality/judge-core.mjs';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { loadCases } from './route.mjs';

export const RECEIPT_SCHEMA = 'jovie-skill-eval-receipt/v1';
export const ROUTE_ID = 'dev.evals';
const ANSWER_SCHEMA = Object.freeze({
  type: 'object',
  properties: { answer: { type: 'string' } },
  required: ['answer'],
  additionalProperties: false,
});

/**
 * The eval model: the route's first, or SKILL_EVAL_MODEL when the route lists it.
 * @param {Record<string, string | undefined>} [env]
 * @param {{ model: string, models: string[] }} [route]
 */
export function pickModel(env = process.env, route = routeFor(ROUTE_ID)) {
  const wanted = env.SKILL_EVAL_MODEL?.trim();
  if (!wanted) return route.model;
  if (!route.models.includes(wanted)) {
    throw new Error(
      `SKILL_EVAL_MODEL ${wanted} is not a ${ROUTE_ID} model (${route.models.join(', ')})`
    );
  }
  return wanted;
}

/** How a receipt names its model: a Claude result, or a labeled proxy. */
export function proxyLabel(model) {
  if (/claude|anthropic/i.test(model)) return null;
  const family = /glm/i.test(model)
    ? 'GLM'
    : /deepseek/i.test(model)
      ? 'DeepSeek'
      : model;
  return `${family} proxy, not a Claude result`;
}

/** The prompt for one run: the task, with the skill's instructions when given. */
export function buildPrompt({ task, skillText }) {
  const ask = `Answer the task. Reply as JSON {"answer": "..."}.\n\nTask:\n${task}`;
  if (!skillText) return ask;
  return `You have this skill loaded. Follow it where it applies.\n\n<skill>\n${skillText}\n</skill>\n\n${ask}`;
}

/**
 * Grade one answer. skillInvoked rules belong to the routing eval and are
 * skipped here.
 * @param {{ text: string }} run
 * @param {Array<Record<string, any>>} expect
 */
export function grade(run, expect) {
  const checks = [];
  const lower = run.text.toLowerCase();
  for (const rule of expect) {
    if ('skillInvoked' in rule) {
      continue;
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

/**
 * One answer through the Workers AI relay. Throws on any relay failure.
 * @param {{ prompt: string, model: string, call?: (options: any) => Promise<{ text: string, usage?: any }> }} options
 */
export async function runRelay({ prompt, model, call = callRelay }) {
  const { text, usage } = await call({
    model,
    content: prompt,
    schema: ANSWER_SCHEMA,
    schemaName: 'skill_eval_answer',
    timeoutMs: 300_000,
  });
  let answer;
  try {
    answer = JSON.parse(text).answer;
  } catch {
    answer = text;
  }
  return { text: String(answer ?? ''), costUsd: usdFor(usage) };
}

/**
 * Evaluate every task of one skill, with and without it.
 * @param {{ root?: string, skill: string, model: string, run?: Function }} options
 */
export async function evaluateSkill({
  root = process.cwd(),
  skill,
  model,
  run = runRelay,
}) {
  const entry = loadCases({ root }).find(c => c.skill === skill);
  if (!entry) throw new Error(`no case file for ${skill}`);
  const tasks = entry.tasks ?? [];
  if (tasks.length === 0) throw new Error(`${entry.file}: no tasks to run`);
  const catalog = collectCatalogVisibleSkills({ root });
  const path = catalog.find(s => s.name === skill)?.paths?.[0];
  if (!path) throw new Error(`no catalog skill named ${skill}`);
  const skillText = readFileSync(resolve(root, path), 'utf8');
  const results = [];
  let costUsd = 0;
  for (const task of tasks) {
    const row = { id: task.id };
    for (const variant of ['with', 'without']) {
      const prompt = buildPrompt({
        task: task.prompt,
        skillText: variant === 'with' ? skillText : '',
      });
      try {
        const out = await run({ prompt, model });
        costUsd += out.costUsd ?? 0;
        row[variant] = grade(out, task.expect ?? []);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        row[variant] = { pass: false, error: message };
      }
    }
    results.push(row);
  }
  const rate = variant =>
    results.filter(r => r[variant].pass).length / results.length;
  const summary = { with: rate('with'), without: rate('without') };
  const errors = results.flatMap(r =>
    ['with', 'without']
      .filter(variant => r[variant].error)
      .map(variant => `${r.id} ${variant}: ${r[variant].error}`)
  );
  return {
    schema: RECEIPT_SCHEMA,
    status: 'executed',
    skill,
    route: ROUTE_ID,
    model,
    proxy: proxyLabel(model),
    ranAt: new Date().toISOString(),
    costUsd,
    summary: { ...summary, lift: summary.with - summary.without },
    results,
    errors,
    verdict:
      errors.length > 0
        ? 'error'
        : summary.with < 1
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

async function main(argv) {
  const at = flag => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  const model = pickModel();
  let skills;
  if (argv.includes('--all')) {
    const plan = planRuns({ maxRuns: Number(at('--max-runs')) });
    const label = proxyLabel(model);
    console.log(
      `[skill-evals] ${plan.runs} runs across ${plan.skills.length} skills on ${model}${label ? ` (${label})` : ''}`
    );
    skills = plan.skills;
  } else if (at('--skill')) {
    skills = [at('--skill')];
  } else {
    throw new Error(
      'usage: live.mjs --skill <name> | --all --max-runs <n> [--out file]'
    );
  }
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const head = git('rev-parse', 'HEAD');
  const trackedChanges = () =>
    git('status', '--porcelain', '--untracked-files=no');
  if (trackedChanges())
    throw new Error('skill eval receipts require a clean tracked checkout');
  const receipts = [];
  for (const skill of skills) {
    receipts.push({ ...(await evaluateSkill({ skill, model })), head });
  }
  if (git('rev-parse', 'HEAD') !== head || trackedChanges()) {
    throw new Error('checkout changed while generating skill eval receipts');
  }
  const out = at('--out');
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    const body = receipts.length === 1 ? receipts[0] : receipts;
    writeFileSync(out, `${JSON.stringify(body, null, 2)}\n`);
  }
  for (const { skill, summary, verdict, proxy, errors } of receipts) {
    const line = `${proxy ? `[${proxy}] ` : ''}${skill}: with ${summary.with}, without ${summary.without}, ${verdict}${errors.length ? ` (${errors.join('; ')})` : ''}`;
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
if (import.meta.url === invokedPath) {
  main(process.argv.slice(2)).catch(error => {
    console.log(`::error title=skill evals::${error.message}`);
    process.exitCode = 1;
  });
}
