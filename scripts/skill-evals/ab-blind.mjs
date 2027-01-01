#!/usr/bin/env node

// Blind A/B eval for skill or rule text (JOV-18435). Extends the skill-eval
// relay stack (live.mjs / dev.evals); does not add a second eval system.
//
//   node scripts/skill-evals/ab-blind.mjs --text-a a.md --text-b b.md [--out receipt.json]
//   node scripts/skill-evals/ab-blind.mjs --file path --base git:BASE --head git:HEAD
//
// Included capacity only: without a covered relay call, records capacity-skipped
// and exits 0. Never use paid fallback.
//
// api-budget: cloudflare-api — respect MAX_AB_RUNS per invocation

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertAbCiBudget } from './ab-ci-budget.mjs';
import { firstAttemptSummary, outcomeDomain } from './first-attempt.mjs';
import {
  grade,
  pickModel,
  proxyLabel,
  ROUTE_ID,
  runRelay,
  runUrl,
} from './live.mjs';

export const AB_RECEIPT_SCHEMA = 'jovie-skill-rule-ab-receipt/v1';
export const AB_TASK_SCHEMA = 'jovie-skill-rule-ab-fixed/v1';
export const FIXED_TASKS_FILE = 'scripts/skill-evals/cases/ab-fixed-tasks.json';
export const DEFAULT_AB_REPEATS = 1;
export const MAX_AB_RUNS = 24;
/** UTF-8 byte cap for one arm's context. Over this, GLM hits finish_reason length. */
export const MAX_AB_CONTEXT_BYTES = 128 * 1024;

export function assertAbContextBudget(text, label, scope) {
  const bytes = Buffer.byteLength(String(text ?? ''), 'utf8');
  if (bytes <= MAX_AB_CONTEXT_BYTES) return;
  const where = scope ? ` (${scope})` : '';
  throw new Error(
    `A/B context ${label}${where} exceeds ${MAX_AB_CONTEXT_BYTES} bytes (${bytes}); skill/rule prose over this budget cannot be judged without truncation`
  );
}

const RED_KINDS = new Set(['deliberate-red', 'invariant']);

export function digestText(text) {
  return createHash('sha256')
    .update(String(text ?? ''), 'utf8')
    .digest('hex');
}

export function fixedTasksDigest({ root = process.cwd() } = {}) {
  return digestText(readFileSync(resolve(root, FIXED_TASKS_FILE), 'utf8'));
}

export function loadFixedTasks({ root = process.cwd() } = {}) {
  const raw = JSON.parse(readFileSync(resolve(root, FIXED_TASKS_FILE), 'utf8'));
  if (raw.schema !== AB_TASK_SCHEMA) {
    throw new Error(`unsupported fixed-task schema ${raw.schema}`);
  }
  const tasks = raw.tasks ?? [];
  if (tasks.length < 10) {
    throw new Error(
      `fixed task set must include at least 10 tasks (${tasks.length})`
    );
  }
  for (const task of tasks) {
    if (!task.id || !task.prompt || !task.source) {
      throw new Error('each fixed task needs id, prompt, and source');
    }
    if (
      !['normal', 'deliberate-red', 'invariant'].includes(task.kind ?? 'normal')
    ) {
      throw new Error(`unknown task kind for ${task.id}`);
    }
  }
  return tasks;
}

/** Blind arms: the model sees arm-one / arm-two, not A vs B. */
export function buildBlindContextPrompt({ task, contextText, armLabel }) {
  const ask = `Answer the task. Reply as JSON {"answer": "..."}.\n\nTask:\n${task}`;
  if (!contextText?.trim()) return ask;
  return `You have agent context loaded as ${armLabel}. Follow it where it applies.\n\n<context data-arm="${armLabel}">\n${contextText}\n</context>\n\n${ask}`;
}

/**
 * Deterministic shuffle from task id + attempt so receipts replay without
 * storing secrets while still mapping arms back to A/B.
 */
export function armMapping({ taskId, attempt, seed = 0 }) {
  const hash = createHash('sha256')
    .update(`${seed}:${taskId}:${attempt}`)
    .digest();
  const swap = hash[0] % 2 === 1;
  return swap ? { armOne: 'B', armTwo: 'A' } : { armOne: 'A', armTwo: 'B' };
}

function armPass(row, armKey, textArm) {
  const arm = row.arms[armKey];
  return row.mapping[armKey] === textArm && arm?.pass === true && !arm.error;
}

export function scoreRow(row) {
  const a =
    (armPass(row, 'armOne', 'A') ? 1 : 0) +
    (armPass(row, 'armTwo', 'A') ? 1 : 0);
  const b =
    (armPass(row, 'armOne', 'B') ? 1 : 0) +
    (armPass(row, 'armTwo', 'B') ? 1 : 0);
  return { a, b };
}

export function decideFromResults({ results, tasks }) {
  const tasksById = new Map(tasks.map(task => [task.id, task]));
  const byTask = new Map();
  for (const row of results)
    byTask.set(row.id, [...(byTask.get(row.id) ?? []), row]);

  const taskScores = [];
  const regressions = [];
  let aGrades = 0;
  let aPasses = 0;
  let bGrades = 0;
  let bPasses = 0;
  for (const [id, rows] of byTask) {
    const kind = tasksById.get(id)?.kind ?? 'normal';
    let taskGradesA = 0;
    let taskGradesB = 0;
    let taskPassesA = 0;
    let taskPassesB = 0;
    for (const row of rows) {
      for (const armKey of ['armOne', 'armTwo']) {
        const letter = row.mapping[armKey];
        if (letter === 'A') {
          taskGradesA += 1;
          aGrades += 1;
          if (row.arms[armKey]?.pass) {
            taskPassesA += 1;
            aPasses += 1;
          }
        }
        if (letter === 'B') {
          taskGradesB += 1;
          bGrades += 1;
          if (row.arms[armKey]?.pass) {
            taskPassesB += 1;
            bPasses += 1;
          }
        }
      }
    }
    const scoreA = taskGradesA ? taskPassesA / taskGradesA : 0;
    const scoreB = taskGradesB ? taskPassesB / taskGradesB : 0;
    taskScores.push({ id, kind, scoreA, scoreB });
    const outcome = outcomeDomain(tasksById.get(id));
    const first = outcome && rows.find(row => row.attempt === 1);
    const scores = first && scoreRow(first);
    if (scores && scores.b < scores.a) {
      regressions.push({
        id,
        kind,
        attempt: 1,
        scoreA: scores.a,
        scoreB: scores.b,
      });
    } else if ((RED_KINDS.has(kind) || outcome) && scoreB + 1e-9 < scoreA) {
      regressions.push({ id, kind, scoreA, scoreB });
    }
  }
  const normals = taskScores.filter(row => row.kind === 'normal');
  const lift =
    normals.length === 0
      ? 0
      : normals.reduce((sum, row) => sum + (row.scoreB - row.scoreA), 0) /
        normals.length;
  const noiseBand = Math.min(0.25, 1 / Math.max(normals.length, 1));
  let verdict = 'inconclusive';
  if (regressions.length > 0) verdict = 'reject-regression';
  else if (Math.abs(lift) <= noiseBand) verdict = 'zero-lift';
  else if (lift > 0) verdict = 'ship-candidate';
  else verdict = 'reject-hurts';
  const scoreA = aGrades ? aPasses / aGrades : 0;
  const scoreB = bGrades ? bPasses / bGrades : 0;
  return {
    summary: {
      lift,
      noiseBand,
      scoreA,
      scoreB,
      ...firstAttemptSummary(tasks, results, scoreRow),
    },
    taskScores,
    regressions,
    verdict,
  };
}

/**
 * @param {{
 *   tasks: any[],
 *   repeats?: number,
 *   maxRuns?: number,
 *   taskIds?: string[],
 * }} options
 */
export function planAbRuns({
  tasks,
  repeats = DEFAULT_AB_REPEATS,
  maxRuns = MAX_AB_RUNS,
  taskIds = undefined,
}) {
  const picked = taskIds
    ? tasks.filter(task => taskIds.includes(task.id))
    : tasks;
  if (picked.length === 0) throw new Error('no tasks selected for A/B eval');
  const runs = picked.length * 2 * repeats;
  if (runs > maxRuns) {
    throw new Error(
      `${runs} relay calls planned (${picked.length} tasks × 2 × ${repeats}), over cap ${maxRuns}`
    );
  }
  return { tasks: picked, runs };
}

/** Digest of the task ids actually executed (CI may run a capped subset). */
export function abTasksDigest(tasks) {
  const ids = tasks.map(task => task.id).sort();
  return digestText(JSON.stringify(ids));
}

/**
 * Largest prefix of fixed tasks that fits the relay cap (tasks × 2 arms × repeats).
 * @param {object[]} tasks
 */
export function loadCiAbTasks(tasks, repeats = 1, maxRuns = MAX_AB_RUNS) {
  const picked = [];
  for (const task of tasks) {
    const candidate = [...picked, task];
    try {
      planAbRuns({ tasks: candidate, repeats, maxRuns });
      picked.push(task);
    } catch {
      break;
    }
  }
  if (picked.length < 10) {
    throw new Error(
      `CI A/B task subset must include at least 10 tasks within cap ${maxRuns}`
    );
  }
  return picked;
}

/**
 * @param {{ textA: string, textB: string, tasks: any[], model: string, repeats?: number, run?: Function, seed?: number, scope?: string, deadlineAt?: number | null }} options
 */
export async function evaluateBlindAb({
  textA,
  textB,
  tasks,
  model,
  repeats = DEFAULT_AB_REPEATS,
  run = runRelay,
  seed = 0,
  scope = 'rule-or-skill',
  deadlineAt = null,
}) {
  assertAbContextBudget(textA, 'textA', scope);
  assertAbContextBudget(textB, 'textB', scope);
  const plan = planAbRuns({ tasks, repeats });
  const results = [];
  let costUsd = 0;
  for (const task of plan.tasks) {
    for (let attempt = 1; attempt <= repeats; attempt += 1) {
      const map = armMapping({ taskId: task.id, attempt, seed });
      const row = {
        id: task.id,
        kind: task.kind ?? 'normal',
        attempt,
        mapping: map,
        arms: {},
      };
      for (const [armKey, variant] of [
        ['armOne', map.armOne],
        ['armTwo', map.armTwo],
      ]) {
        assertAbCiBudget(deadlineAt);
        const contextText = variant === 'A' ? textA : textB;
        const prompt = buildBlindContextPrompt({
          task: task.fixture
            ? `${task.prompt}\n\nTest fixture:\n${task.fixture}`
            : task.prompt,
          contextText,
          armLabel: armKey === 'armOne' ? 'arm-one' : 'arm-two',
        });
        try {
          const out = await run({ prompt, model });
          costUsd += out.costUsd ?? 0;
          row.arms[armKey] = grade(out, task.expect ?? []);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          row.arms[armKey] = { pass: false, error: message };
        }
      }
      results.push(row);
    }
  }
  const decision = decideFromResults({ results, tasks: plan.tasks });
  const errors = results.flatMap(row =>
    ['armOne', 'armTwo']
      .filter(key => row.arms[key]?.error)
      .map(
        key => `${row.id} attempt ${row.attempt} ${key}: ${row.arms[key].error}`
      )
  );
  return {
    schema: AB_RECEIPT_SCHEMA,
    status: errors.length ? 'incomplete' : 'executed',
    issue: 'JOV-18435',
    scope,
    route: ROUTE_ID,
    model,
    proxy: proxyLabel(model),
    ranAt: new Date().toISOString(),
    costUsd,
    repeats,
    textA: digestText(textA),
    textB: digestText(textB),
    blind: true,
    tasks: plan.tasks.length,
    ...decision,
    results,
    errors,
    verdict: errors.length > 0 ? 'error' : decision.verdict,
    resultsDigest: digestText(JSON.stringify(results)),
  };
}

export function digestAbResults(results) {
  return digestText(JSON.stringify(results));
}

export function capacitySkippedReceipt({
  textA,
  textB,
  scope,
  reason = 'no covered relay capacity',
}) {
  return {
    schema: AB_RECEIPT_SCHEMA,
    status: 'capacity-skipped',
    issue: 'JOV-18435',
    scope,
    ranAt: new Date().toISOString(),
    textA: digestText(textA),
    textB: digestText(textB),
    blind: true,
    reason,
    verdict: 'capacity-skipped',
  };
}

export function readGitFile(rev, path, { root = process.cwd() } = {}) {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (rev.startsWith('git:')) {
    const sha = rev.slice(4);
    return git('show', `${sha}:${path}`);
  }
  return readFileSync(resolve(root, rev), 'utf8');
}

async function main(argv) {
  const at = flag => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const model = pickModel();
  const out = at('--out');
  const scope = at('--scope') ?? 'rule-or-skill';
  const seed = Number(at('--seed') ?? 0);
  const repeats = Number(at('--repeats') ?? DEFAULT_AB_REPEATS);
  const taskFilter = at('--tasks')?.split(',').filter(Boolean);
  let textA = at('--text-a');
  let textB = at('--text-b');
  const file = at('--file');
  const base = at('--base');
  const head = at('--head');
  if (file && base && head) {
    textA = readGitFile(`git:${base}`, file);
    textB = readGitFile(`git:${head}`, file);
  }
  if (!textA || !textB) {
    throw new Error(
      'usage: ab-blind.mjs --text-a FILE --text-b FILE | --file PATH --base SHA --head SHA [--out receipt.json]'
    );
  }
  const tasks = loadFixedTasks();
  const picked = taskFilter
    ? tasks.filter(task => taskFilter.includes(task.id))
    : tasks;
  planAbRuns({ tasks: picked, repeats });
  const runFactory = process.env.AB_EVAL_CALL_MODULE?.trim();
  let run;
  if (runFactory) {
    const mod = await import(pathToFileURL(resolve(runFactory)).href);
    if (typeof mod.default !== 'function') {
      throw new Error('AB_EVAL_CALL_MODULE must default-export a relay call');
    }
    run = mod.default;
  } else {
    const { createCoveredAbRun } = await import('./ab-covered-run.mjs');
    run = createCoveredAbRun();
  }
  let receipt;
  try {
    const headSha =
      at('--head') ??
      execFileSync('git', ['rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim();
    receipt = {
      ...(await evaluateBlindAb({
        textA,
        textB,
        tasks: picked,
        model,
        repeats,
        run,
        seed,
        scope,
      })),
      head: headSha,
      runUrl: runUrl() ?? undefined,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/metered|covered inference|capacity/i.test(message)) {
      receipt = capacitySkippedReceipt({
        textA,
        textB,
        scope,
        reason: message,
      });
    } else {
      throw error;
    }
  }
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, `${JSON.stringify(receipt, null, 2)}\n`);
  }
  const { verdict } = receipt;
  const summary = 'summary' in receipt ? receipt.summary : undefined;
  const first = summary?.firstAttempt;
  if (first && 'errors' in receipt && !receipt.errors.length) {
    console.log(
      `[ab-blind] First attempts on outcome tasks: A ${first.A.passed}/${first.eligible}, B ${first.B.passed}/${first.eligible}`
    );
  }
  const line = `A/B ${scope}: A=${summary?.scoreA ?? 'n/a'} B=${summary?.scoreB ?? 'n/a'} lift=${summary?.lift ?? 'n/a'} → ${verdict}`;
  if (verdict === 'ship-candidate') console.log(`[ab-blind] ${line}`);
  else if (
    ['capacity-skipped', 'zero-lift', 'inconclusive'].includes(verdict)
  ) {
    console.log(`::notice title=ab-blind::${line}`);
  } else console.log(`::warning title=ab-blind::${line}`);
}

const invoked = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invoked) {
  main(process.argv.slice(2)).catch(error => {
    console.log(`::error title=ab-blind::${error.message}`);
    process.exitCode = 1;
  });
}
