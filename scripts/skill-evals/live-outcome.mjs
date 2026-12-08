import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RECEIPT_SCHEMA } from './live.mjs';

const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;

function readReceipts(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const receipts = Array.isArray(data) ? data : [data];
  if (
    receipts.length === 0 ||
    !receipts.every(
      receipt =>
        receipt?.schema === RECEIPT_SCHEMA &&
        (receipt.status === undefined || receipt.status === 'executed') &&
        Array.isArray(receipt.results) &&
        receipt.results.length > 0 &&
        Number.isFinite(Date.parse(receipt.ranAt))
    )
  ) {
    throw new Error(
      'Expected live eval receipts with at least one task per skill'
    );
  }
  return receipts;
}

function liveOutcome({
  runToday,
  evalStepOutcome,
  receiptsFile,
  now = Date.now(),
}) {
  const offDay = runToday === 'false';
  if (
    !offDay &&
    (runToday !== 'true' || !['success', 'failure'].includes(evalStepOutcome))
  ) {
    return {
      outcome: 'not-run',
      ok: false,
      detail: 'The scheduled live eval step did not run.',
    };
  }
  let receipts;
  try {
    receipts = readReceipts(receiptsFile);
  } catch (error) {
    return {
      outcome: offDay ? 'skipped-overdue' : 'not-run',
      ok: false,
      detail: `No usable ${offDay ? 'prior ' : ''}live eval receipt: ${error.message}`,
    };
  }

  if (offDay) {
    const latest = Math.max(
      ...receipts.map(receipt => Date.parse(receipt.ranAt))
    );
    const age = now - latest;
    const ok = age >= 0 && age < SIX_DAYS_MS;
    return {
      outcome: ok ? 'skipped-not-due' : 'skipped-overdue',
      ok,
      detail: `Last executed receipt: ${new Date(latest).toISOString()}. A skip requires a receipt less than six days old.`,
    };
  }

  const ok =
    evalStepOutcome === 'success' &&
    receipts.every(receipt => receipt.verdict === 'earns-its-place');
  return {
    outcome: 'executed',
    ok,
    detail: ok
      ? 'All evaluated skills earned their place.'
      : 'The live eval verdict was red.',
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { RUN_TODAY, EVAL_STEP_OUTCOME, RUNNER_TEMP, GITHUB_OUTPUT } =
    process.env;
  const { outcome, ok, detail } = liveOutcome({
    runToday: RUN_TODAY,
    evalStepOutcome: EVAL_STEP_OUTCOME,
    receiptsFile: join(
      RUNNER_TEMP,
      RUN_TODAY === 'false'
        ? 'skill-evals/previous.json'
        : 'skill-evals/receipts.json'
    ),
  });
  appendFileSync(
    GITHUB_OUTPUT,
    `outcome=${outcome}\nremediation_qualified=${outcome === 'executed' && ok}\n`
  );
  console.log(
    `::${ok ? 'notice' : 'error'} title=Live skill eval ${outcome}::${detail}`
  );
  process.exitCode = ok ? 0 : 1;
}
