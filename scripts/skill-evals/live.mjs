#!/usr/bin/env node
// Live skill evals with ablation (JOV-16167): run each task in a skill's case
// file in paired attempts with and without the skill, and grade each answer.
// A difference inside the noise band is inconclusive.
//
// The dev.evals route is metered. Keep scheduled and manual inference
// blocked until a covered transport verifies capacity for the whole batch.
// The model sees the task, plus the skill's SKILL.md in the "with" run, and
// nothing else: no tools, files or memory. Whether an agent picks the right
// skill is the routing eval's job (route.mjs), so skillInvoked rules are left
// to it here. Missing evidence is not a successful eval.
//
//   node scripts/skill-evals/live.mjs --skill copywriting [--out receipt.json]
//   node scripts/skill-evals/live.mjs --all --max-runs 24 [--out receipt.json]
//
// Both modes default to three repeats and refuse plans over the 24-call cap.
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
import { routeFor, usdFor } from '../output-quality/judge-core.mjs';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { firstAttemptSummary } from './first-attempt.mjs';
import { checkOutcome } from './outcomes.mjs';
import { loadCases } from './route.mjs';

export const RECEIPT_SCHEMA = 'jovie-skill-eval-receipt/v1';
export const ROUTE_ID = 'dev.evals';
export const DEFAULT_REPEATS = 3;
export const MAX_RUNS = 24;

function validateRepeats(repeats) {
  if (!Number.isSafeInteger(repeats) || repeats < 1) {
    throw new Error('--repeats must be a positive whole number');
  }
}

export function summarizePairs(results, tasks = []) {
  const count = variant => results.filter(row => row[variant].pass).length;
  const withSkill = count('with');
  const withoutSkill = count('without');
  const pairs = results.length;
  const lift = (withSkill - withoutSkill) / pairs;
  // One paired result can shift lift by up to one pass-rate increment.
  // Cap the heuristic band at 25 points so very small samples can report
  // a clear separation. This is not a statistical confidence interval.
  const noiseBand = Math.min(0.25, 1 / pairs);
  return {
    summary: {
      ...firstAttemptSummary(tasks, results),
      with: withSkill / pairs,
      without: withoutSkill / pairs,
      lift,
      noiseBand,
    },
    verdict:
      Math.abs(lift) <= noiseBand
        ? 'inconclusive'
        : lift > 0
          ? 'earns-its-place'
          : 'no-lift',
  };
}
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

/** The GitHub run URL when CI provides one, else null. */
export function runUrl(env = process.env) {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = env;
  return GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
    ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
    : null;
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
 * @param {{ text: unknown, error?: string }} run
 * @param {Array<Record<string, any>>} expect
 */
export function grade(run, expect) {
  const checks = [];
  if (run?.error || typeof run?.text !== 'string' || !run.text.trim()) {
    return { pass: false, checks: [{ ok: false, reason: 'missing-answer' }] };
  }
  const lower = run.text.toLowerCase();
  for (const rule of expect) {
    if ('skillInvoked' in rule) {
      continue;
    } else if ('outcome' in rule) {
      checks.push({ rule, ...checkOutcome(rule.outcome, run.text) });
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
export async function runRelay({ prompt, model, call }) {
  if (!call)
    throw new Error('Workers AI is metered; covered inference required');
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
 * @param {{ root?: string, skill: string, model: string, repeats?: number, run?: Function }} options
 */
export async function evaluateSkill({
  root = process.cwd(),
  skill,
  model,
  repeats = DEFAULT_REPEATS,
  run = runRelay,
}) {
  validateRepeats(repeats);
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
    const prompts = Object.fromEntries(
      ['with', 'without'].map(variant => [
        variant,
        buildPrompt({
          task: task.prompt,
          skillText: variant === 'with' ? skillText : '',
        }),
      ])
    );
    for (let attempt = 1; attempt <= repeats; attempt += 1) {
      const row = { id: task.id, attempt };
      for (const variant of attempt % 2 === 1
        ? ['with', 'without']
        : ['without', 'with']) {
        try {
          const out = await run({ prompt: prompts[variant], model });
          costUsd += out.costUsd ?? 0;
          row[variant] = grade(out, task.expect ?? []);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          row[variant] = { pass: false, error: message };
        }
      }
      results.push(row);
    }
  }
  const { summary, verdict } = summarizePairs(results, tasks);
  const errors = results.flatMap(r =>
    ['with', 'without']
      .filter(variant => r[variant].error)
      .map(
        variant =>
          `${r.id} attempt ${r.attempt} ${variant}: ${r[variant].error}`
      )
  );
  return {
    schema: RECEIPT_SCHEMA,
    status: errors.length ? 'incomplete' : 'executed',
    skill,
    route: ROUTE_ID,
    model,
    proxy: proxyLabel(model),
    ranAt: new Date().toISOString(),
    costUsd,
    repeats,
    summary,
    results,
    errors,
    verdict: errors.length > 0 ? 'error' : verdict,
  };
}

/**
 * Every skill with tasks and the runs they cost, refused past the cap.
 * @param {{ root?: string, maxRuns?: number, repeats?: number, skill?: string }} options
 */
export function planRuns({
  root = process.cwd(),
  maxRuns = MAX_RUNS,
  repeats = DEFAULT_REPEATS,
  skill,
} = {}) {
  validateRepeats(repeats);
  if (!Number.isInteger(maxRuns) || maxRuns < 1 || maxRuns > MAX_RUNS) {
    throw new Error(
      `--max-runs must be a positive whole number at most ${MAX_RUNS}`
    );
  }
  const skills = loadCases({ root })
    .filter(
      entry =>
        (!skill || entry.skill === skill) && (entry.tasks ?? []).length > 0
    )
    .map(entry => ({
      skill: entry.skill,
      runs: entry.tasks.length * 2 * repeats,
    }));
  const runs = skills.reduce((sum, entry) => sum + entry.runs, 0);
  if (skills.length === 0) throw new Error('no case file has tasks to run');
  if (runs > maxRuns) {
    throw new Error(
      `${runs} runs planned across ${skills.length} skills, over --max-runs ${maxRuns}: reduce --repeats or trim tasks`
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
  const skill = at('--skill');
  if (Boolean(skill) === argv.includes('--all')) {
    throw new Error(
      'usage: live.mjs --skill <name> | --all [--max-runs <n>] [--repeats <n>] [--out file]'
    );
  }
  const numberAt = flag => (argv.includes(flag) ? Number(at(flag)) : undefined);
  const repeats = numberAt('--repeats') ?? DEFAULT_REPEATS;
  const plan = planRuns({ skill, repeats, maxRuns: numberAt('--max-runs') });
  const label = proxyLabel(model);
  console.log(
    `[skill-evals] ${plan.runs} runs across ${plan.skills.length} skills on ${model}${label ? ` (${label})` : ''}`
  );
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const head = git('rev-parse', 'HEAD');
  const trackedChanges = () =>
    git('status', '--porcelain', '--untracked-files=no');
  if (trackedChanges())
    throw new Error('skill eval receipts require a clean tracked checkout');
  const receipts = [];
  for (const skill of plan.skills) {
    receipts.push({
      ...(await evaluateSkill({ skill, model, repeats })),
      head,
    });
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
    const line = `${proxy ? `[${proxy}] ` : ''}${skill}: with pass rate ${summary.with}, without pass rate ${summary.without}, lift ${summary.lift}, noise band ±${summary.noiseBand}, ${verdict}${errors.length ? ` (${errors.join('; ')})` : ''}`;
    if (verdict === 'earns-its-place') {
      console.log(`[skill-evals] ${line}`);
    } else if (verdict === 'inconclusive') {
      console.log(`::notice title=skill eval ${skill}::${line}`);
    } else {
      console.log(`::error title=skill eval ${skill}::${line}`);
      process.exitCode = 1;
    }
  }
  const red = receipts.filter(
    ({ verdict }) => verdict !== 'earns-its-place' && verdict !== 'inconclusive'
  );
  if (red.length && out) {
    const ref = runUrl() ?? '<the failing run>';
    for (const { skill, verdict, errors } of red) {
      if (verdict === 'no-lift') {
        console.log(
          `[skill-evals] papercut ${skill}: node scripts/skill-evals/record.mjs --from-receipt ${out} --ref ${ref}, then fix the skill body`
        );
      } else {
        console.log(
          `[skill-evals] ${skill} verdict ${verdict}${errors.length ? ` (${errors.join('; ')})` : ''}: re-run the eval; record with --from-receipt ${out} --ref ${ref} only once the cause is a skill defect`
        );
      }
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
