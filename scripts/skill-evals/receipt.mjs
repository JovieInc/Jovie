import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { planRuns, RECEIPT_SCHEMA } from './live.mjs';

import { shouldRun } from './schedule.mjs';

const HISTORY_SCHEMA = 'jovie-skill-eval-history/v1';
const HISTORY_LIMIT = 12;

export function appendVerdicts(history, receipts) {
  if (history && history.schema !== HISTORY_SCHEMA) {
    throw new Error('Unrecognized skill verdict history schema');
  }
  const skills = new Map(Object.entries(history?.skills ?? {}));
  for (const {
    skill,
    ranAt,
    head,
    model,
    proxy,
    repeats,
    verdict,
    summary,
  } of receipts) {
    const prior = skills.get(skill) ?? [];
    const entries = prior.filter(
      row => row.ranAt !== ranAt || row.head !== head
    );
    entries.push({ ranAt, head, model, proxy, repeats, verdict, summary });
    skills.set(skill, entries.slice(-HISTORY_LIMIT));
  }
  return { schema: HISTORY_SCHEMA, skills: Object.fromEntries(skills) };
}

export function isDue(previous, now) {
  return shouldRun({ previous, now });
}

export function runOutcome(decision, receipts, plannedTasks, now) {
  const rows = Array.isArray(receipts) ? receipts : [receipts];
  const tasks = rows.flatMap(row => row?.results ?? []);
  const executed =
    decision === 'run' &&
    tasks.length > 0 &&
    tasks.length === plannedTasks &&
    rows.every(
      row => row?.schema === RECEIPT_SCHEMA && row.results?.length > 0
    ) &&
    tasks.every(
      task =>
        typeof task.with?.pass === 'boolean' &&
        typeof task.without?.pass === 'boolean' &&
        !task.with.error &&
        !task.without.error
    );
  const status = executed
    ? 'executed'
    : ['skipped-not-due', 'skipped-overdue'].includes(decision)
      ? decision
      : 'not-run';
  return {
    schema: RECEIPT_SCHEMA,
    status,
    ranAt: now.toISOString(),
    tasks: executed ? tasks.length : 0,
  };
}

function readReceipt(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function main(args) {
  const [command, path, receiptPath, priorHistoryPath, historyPath] = args;
  const now = new Date();
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (command === 'due') {
    const due = isDue(readReceipt(path), now);
    const { WEEKDAY: weekday, FORCE_EVAL } = process.env;
    const matchesOverride = weekday && shouldRun({ now, weekday });
    const decision =
      FORCE_EVAL === 'true' || matchesOverride
        ? 'run'
        : !due
          ? 'skipped-not-due'
          : weekday
            ? 'skipped-overdue'
            : 'run';
    appendFileSync(GITHUB_OUTPUT, `decision=${decision}\n`);
    console.log(`Skill eval decision: ${decision}`);
    return;
  }
  if (command !== 'verify') throw new Error('expected due or verify');
  const { DECISION: decision, EVAL_STEP_OUTCOME: evalStepOutcome } =
    process.env;
  const evalRan =
    evalStepOutcome === 'success' || evalStepOutcome === 'failure';
  const receipts = evalRan ? readReceipt(path) : null;
  const plannedTasks = receipts
    ? planRuns({ maxRuns: Number(process.env.MAX_RUNS) }).runs / 2
    : 0;
  const receipt = runOutcome(decision, receipts, plannedTasks, now);
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  const executed = receipt.status === 'executed';
  const rows = Array.isArray(receipts) ? receipts : [receipts];
  const passed =
    executed &&
    evalStepOutcome === 'success' &&
    rows.every(row =>
      ['earns-its-place', 'inconclusive'].includes(row.verdict)
    );
  const qualified =
    passed && rows.every(row => row.verdict === 'earns-its-place');
  if (executed && historyPath) {
    const history = appendVerdicts(readReceipt(priorHistoryPath), rows);
    writeFileSync(historyPath, `${JSON.stringify(history, null, 2)}\n`);
  }
  appendFileSync(
    GITHUB_OUTPUT,
    `outcome=${receipt.status}\nremediation_qualified=${qualified}\n`
  );
  const summary = `Skill eval: ${receipt.status} (${receipt.tasks} completed tasks)`;
  appendFileSync(GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (executed) {
    for (const row of rows) {
      const first = row.summary?.firstAttempt;
      if (!first) continue;
      appendFileSync(
        GITHUB_STEP_SUMMARY,
        `First-attempt outcomes for ${row.skill} · with guidance ${first.with.passed}/${first.eligible} · without ${first.without.passed}/${first.eligible}\n`
      );
    }
  }
  if (!passed && receipt.status !== 'skipped-not-due') {
    const causes = rows
      .flatMap(row =>
        (row?.errors ?? []).map(error => `${row.skill}: ${error}`)
      )
      .slice(0, 3);
    throw new Error(
      `${summary}. A due eval requires a complete live receipt with no decisive regression.${
        causes.length ? ` Relay causes: ${causes.join(' | ')}` : ''
      }`
    );
  }
  console.log(summary);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2));
}
