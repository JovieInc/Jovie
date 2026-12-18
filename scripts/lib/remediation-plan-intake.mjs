import { appendFileSync } from 'node:fs';

export const RETRY_DELAYS_MS = [1_000, 4_000];

const TRANSIENT_REASON = /(?:_transport|_5\d\d|^linear_rate_limited)$/;

export function isTransientUpsertFailure(reason) {
  return TRANSIENT_REASON.test(String(reason ?? ''));
}

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function upsertWithRetry(args, { upsert, sleep, retryDelaysMs }) {
  let result;
  for (let attempt = 0; ; attempt++) {
    result = await upsert(args);
    if (result?.ok) return { result, attempts: attempt + 1 };
    if (
      !isTransientUpsertFailure(result?.reason) ||
      attempt >= retryDelaysMs.length
    )
      return { result, attempts: attempt + 1 };
    await sleep(retryDelaysMs[attempt]);
  }
}

/**
 * Files each plan independently. Transient Linear failures retry with backoff;
 * if they still fail the plan is returned as pending so the other filings land
 * and the next scheduled run (idempotent by fingerprint) files it. Permanent
 * failures are thrown after every plan has been attempted.
 *
 * @param {any[]} plans
 * @param {{
 *   dryRun?: boolean,
 *   upsert?: (args: any) => Promise<any>,
 *   apiKey?: string,
 *   sleep?: (ms: number) => Promise<void>,
 *   retryDelaysMs?: number[],
 * }} options
 */
export async function fileRemediationPlans(
  plans,
  {
    dryRun = false,
    upsert,
    apiKey,
    sleep = realSleep,
    retryDelaysMs = RETRY_DELAYS_MS,
  }
) {
  if (dryRun)
    return {
      filed: plans.map(plan => ({ ...plan, action: 'dry-run' })),
      pending: [],
    };
  const filed = [];
  const pending = [];
  const failed = [];
  for (const plan of plans) {
    const { result, attempts } = await upsertWithRetry(
      {
        fingerprint: plan.fingerprint,
        title: plan.title,
        description: plan.description,
        priority: plan.priority,
        createStateName: 'Todo',
        reopenTerminal: true,
        apiKey,
      },
      { upsert, sleep, retryDelaysMs }
    );
    if (!result?.ok) {
      const reason = result?.reason || 'linear_upsert_failed';
      if (isTransientUpsertFailure(reason))
        pending.push({
          fingerprint: plan.fingerprint,
          title: plan.title,
          reason,
          attempts,
        });
      else failed.push(`${plan.fingerprint}: ${reason}`);
      continue;
    }
    filed.push({
      fingerprint: plan.fingerprint,
      title: plan.title,
      action: result.action,
      reopened: result.reopened === true,
      identifier: result.identifier ?? null,
      url: result.url ?? null,
    });
  }
  if (failed.length > 0) throw new Error(failed.join('; '));
  return { filed, pending };
}

/** Job-summary section listing Linear filings that stayed pending after retries. */
export function renderPendingSummary(mode, pending) {
  if (!pending?.length) return '';
  return [
    `### Remediation sweep (${mode}): ${pending.length} Linear filing(s) pending`,
    '',
    'Linear stayed unreachable after retries. The other filings went through; the next run retries these by fingerprint.',
    '',
    '| Fingerprint | Reason | Attempts |',
    '| --- | --- | --- |',
    ...pending.map(
      item =>
        `| \`${item.fingerprint}\` | \`${item.reason}\` | ${item.attempts} |`
    ),
    '',
  ].join('\n');
}

/**
 * Emits sweep warnings as annotations and appends pending filings to the job summary.
 *
 * @param {{ mode: string, warnings: string[], pending?: any[] }} report
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   log?: { error: (message: string) => void, log: (message: string) => void },
 * }} [options]
 */
export function reportSweepOutcome(
  report,
  { env = process.env, log = console } = {}
) {
  for (const message of report.warnings) {
    log.error(message);
    if (env.GITHUB_ACTIONS === 'true') log.log(`::warning::${message}`);
  }
  const summary = renderPendingSummary(report.mode, report.pending);
  if (summary && env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}
