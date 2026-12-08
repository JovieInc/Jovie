import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { planRuns, RECEIPT_SCHEMA } from './live.mjs';

const MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;

export function isDue(prior, now) {
  const age = now - Date.parse(prior?.ranAt);
  return !(
    prior?.schema === RECEIPT_SCHEMA &&
    prior.status === 'executed' &&
    Number.isSafeInteger(prior.tasks) &&
    prior.tasks > 0 &&
    age >= 0 &&
    age < MAX_AGE_MS
  );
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
    : decision === 'skipped-not-due'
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
  const [command, path, receiptPath] = args;
  const now = new Date();
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (command === 'due') {
    const due = isDue(readReceipt(path), now);
    const weekday = process.env.WEEKDAY;
    const decision =
      process.env.GITHUB_EVENT_NAME === 'workflow_dispatch'
        ? 'run'
        : !due
          ? 'skipped-not-due'
          : weekday && Number(weekday) !== (now.getUTCDay() || 7)
            ? 'skipped-overdue'
            : 'run';
    appendFileSync(GITHUB_OUTPUT, `decision=${decision}\n`);
    console.log(`Skill eval decision: ${decision}`);
    return;
  }
  if (command !== 'verify') throw new Error('expected due or verify');
  const decision = process.env.DECISION;
  const receipts = readReceipt(path);
  const plannedTasks = receipts
    ? planRuns({ maxRuns: Number(process.env.MAX_RUNS) }).runs / 2
    : 0;
  const receipt = runOutcome(decision, receipts, plannedTasks, now);
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  const executed = receipt.status === 'executed';
  appendFileSync(GITHUB_OUTPUT, `remediation_qualified=${executed}\n`);
  const summary = `Skill eval: ${receipt.status} (${receipt.tasks} completed tasks)`;
  appendFileSync(GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (receipt.status === 'not-run') {
    throw new Error(`${summary}. A due eval requires a complete live receipt.`);
  }
  console.log(summary);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2));
}
