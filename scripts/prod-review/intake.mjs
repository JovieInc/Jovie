#!/usr/bin/env node
/**
 * Production page review intake. Reads the reviewer's JSON report and files
 * or updates ONE Linear issue per red rule (Todo, so the fix lanes pick it
 * up), and resolves the issue of every rule that came back green. The next
 * deploy's review is the verification: a fix counts once its rule is green.
 * A rule that crashed or checked nothing proves nothing and resolves nothing.
 *
 *   PROD_REVIEW_REPORT=report.json node scripts/prod-review/intake.mjs
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  closeLinearIssueByFingerprint,
  logRemediationDryRun,
  remediationTriggersEnabled,
  upsertLinearIssueByTitleFingerprint,
} from '../lib/linear-issue-intake.mjs';
import { withLinearRateLimitRetry } from '../lib/linear-rate-limit-retry.mjs';
import { RULES } from './checks-chrome.mjs';

export const PROD_REVIEW_KEYS = Object.freeze(Object.values(RULES));
const MAX_FINDINGS_IN_ISSUE = 25;

export function planIntake(report) {
  if (!report || !Array.isArray(report.results))
    return { verdict: 'unmeasured', upserts: [], resolves: [] };
  const unknown = report.results
    .map(r => r.rule)
    .filter(rule => !PROD_REVIEW_KEYS.includes(rule));
  if (unknown.length)
    throw new Error(`Unknown production review rules: ${unknown.join(', ')}`);
  const upserts = report.results.filter(r => r.findings.length > 0);
  const resolves = report.results
    .filter(r => r.findings.length === 0 && !r.crashed && r.checked > 0)
    .map(r => r.rule);
  return { verdict: upserts.length ? 'red' : 'green', upserts, resolves };
}

export function issueTitle(result) {
  return `P1: production page review: ${result.title} (${result.rule})`;
}

/**
 * @param {any} result
 * @param {any} report
 * @param {{ runUrl?: string, sha?: string }} [options]
 */
export function issueDescription(result, report, { runUrl, sha } = {}) {
  const shown = result.findings.slice(0, MAX_FINDINGS_IN_ISSUE);
  return [
    `The post-deploy production page reviewer found ${result.findings.length} problem(s) for **${result.title}** on ${report.base}, checked ${report.checkedAt}${sha ? ` at ${sha.slice(0, 12)}` : ''}.`,
    '',
    '## Evidence (rendered production HTML and CSS at 1440px, dark)',
    ...shown.map(f => `- ${f.url}: ${f.message}`),
    result.findings.length > shown.length
      ? `- …and ${result.findings.length - shown.length} more in the run report.`
      : '',
    '',
    '## Reproduce',
    '```sh',
    `node scripts/prod-review/review.mjs --rules ${result.rule}`,
    '```',
    '',
    'Fix the product (the shared component, token or copy) so the rule holds on every page; do not add an exception to the reviewer. The next production deploy re-runs the review and resolves this issue when the rule is green.',
    '',
    runUrl ? `Run: ${runUrl}` : '',
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
}

/**
 * @param {{ upserts: any[], resolves: string[] }} plan
 * @param {any} report
 * @param {{ runUrl?: string, runId?: string, sha?: string, fetchImpl?: typeof fetch }} [options]
 */
export async function applyIntake(
  plan,
  report,
  { runUrl, runId, sha, fetchImpl } = {}
) {
  if (!remediationTriggersEnabled()) {
    return logRemediationDryRun({
      action: 'prod-review',
      key: 'prod-review',
      fingerprint: 'prod-review',
      upserts: plan.upserts.map(r => r.rule),
      resolves: plan.resolves,
    });
  }
  const results = [];
  for (const result of plan.upserts) {
    results.push(
      await withLinearRateLimitRetry(
        () =>
          upsertLinearIssueByTitleFingerprint({
            fingerprint: result.rule,
            labelKey: result.rule,
            title: issueTitle(result),
            description: issueDescription(result, report, { runUrl, sha }),
            priority: 2,
            createStateName: 'Todo',
            reopenTerminal: true,
            fetchImpl,
          }),
        { label: `prod review ${result.rule}` }
      )
    );
  }
  for (const rule of plan.resolves) {
    const resolve = () =>
      closeLinearIssueByFingerprint({
        fingerprint: rule,
        labelKey: rule,
        comment: `The post-deploy production page review came back green for ${rule}.`,
        runId,
        fetchImpl,
      });
    results.push(
      await withLinearRateLimitRetry(
        async () => {
          const result = await resolve();
          // Both lookups precede mutations, so a transport failure is safe to retry.
          if (
            result.reason === 'linear_close_search_transport' ||
            result.reason === 'linear_close_label_search_transport'
          ) {
            return resolve();
          }
          return result;
        },
        { label: `prod review resolve ${rule}` }
      )
    );
  }
  const failed = results.filter(
    r => r && r.ok === false && r.reason !== 'not_found'
  );
  return { ok: failed.length === 0, results, failed };
}

export function summarize(report, plan) {
  const lines = [`Production page review: ${plan.verdict} (${report.base})`];
  for (const r of plan.upserts)
    lines.push(`- red ${r.rule}: ${r.findings.length} finding(s), ${r.title}`);
  for (const rule of plan.resolves) lines.push(`- green ${rule}`);
  if (report.stats)
    lines.push(
      `- cost: ${report.stats.pageLoads} page loads, ${report.stats.assetLoads} stylesheet loads, no model calls`
    );
  return lines.join('\n');
}

/** @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch }} [options] */
export async function runIntake({ env = process.env, fetchImpl } = {}) {
  const report = JSON.parse(readFileSync(env.PROD_REVIEW_REPORT, 'utf8'));
  const plan = planIntake(report);
  if (plan.verdict === 'unmeasured')
    throw new Error(
      'Production review report has no results; nothing filed or resolved.'
    );
  const result = await applyIntake(plan, report, {
    runUrl: env.PROD_REVIEW_RUN_URL,
    runId: env.GITHUB_RUN_ID,
    sha: env.PROD_REVIEW_SHA,
    fetchImpl,
  });
  if (result && result.ok === false)
    throw new Error(
      `Production review intake failed for ${result.failed.length} issue(s): ${result.failed.map(f => f.reason).join(', ')}`
    );
  return { plan, summary: summarize(report, plan) };
}

async function main() {
  const { plan, summary } = await runIntake();
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  // Red is the loop's signal, not a broken job: the issues carry the work.
  console.log(JSON.stringify({ verdict: plan.verdict }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
