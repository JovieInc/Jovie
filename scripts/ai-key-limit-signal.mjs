#!/usr/bin/env node
/**
 * node scripts/ai-key-limit-signal.mjs <routing-check.json>
 *
 * Files one Linear issue per Gateway key, level and UTC month when
 * scripts/ai-routing-check.mjs finds the key at 80% (near) or 100% (reached) of
 * its monthly limit in ops/registry/spend.json. The fingerprint, and so the
 * remediation:<fingerprint> label, carries the key, level and month: a later
 * run in the same month finds that issue in any state and leaves it alone, and
 * a new month files a new one. It reads only the receipt, so it runs and
 * signals whether the AI Routing Drift job is green or red. Reuses the Linear
 * dedup path spend-guard.yml files through (scripts/lib/linear-issue-intake.mjs).
 * REMEDIATION_INTAKE_DISABLED=1 is the same kill switch.
 *
 * api-budget: linear-requests 4/hr - once a day from the AI Routing Drift job, one search plus at most two writes per key over 80%
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { upsertLinearIssueByTitleFingerprint } from './lib/linear-issue-intake.mjs';

const LEVELS = { near: 3, reached: 2 };

/** remediation-key-safe slug: lowercase [a-z0-9] runs joined by dashes. */
function slug(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
}

export function keyLimitFingerprint(keyName, status, month) {
  return `ai-gateway-key-limit-${slug(keyName)}-${status}-${month}`;
}

/** The near or reached limits in a routing-check receipt, one signal each. */
export function keyLimitSignals(receipt) {
  const month = String(receipt?.checkedAt ?? '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/u.test(month)) return [];
  return (receipt?.keyLimits ?? [])
    .filter(limit => limit?.status in LEVELS)
    .map(limit => {
      const reached = limit.status === 'reached';
      const fingerprint = keyLimitFingerprint(
        limit.keyName,
        limit.status,
        month
      );
      return {
        fingerprint,
        priority: LEVELS[limit.status],
        title: `AI Gateway key ${limit.keyName} ${reached ? 'reached' : 'is at'} ${limit.percent}% of its $${limit.limitUsd} ${month} limit (${fingerprint})`,
        detail: [
          `Key: ${limit.keyName} (spend.json entry ${limit.id})`,
          `Month to date (${month}, UTC): $${limit.spentUsd} of $${limit.limitUsd}, ${limit.percent}%`,
          `Checked at: ${receipt.checkedAt}`,
          reached
            ? 'The Gateway refuses this key until the month resets or the limit is raised.'
            : 'Warns at 80%; the Gateway refuses this key at 100%.',
        ].join('\n'),
      };
    });
}

export async function fileKeyLimitSignals({
  receipt,
  runUrl = '',
  apiKey,
  fetchImpl = fetch,
  upsert = upsertLinearIssueByTitleFingerprint,
}) {
  const results = [];
  for (const signal of keyLimitSignals(receipt)) {
    const result = await upsert({
      fingerprint: signal.fingerprint,
      title: signal.title,
      description: [
        'Source-workflow: cost-anomaly-gate.yml (AI Routing Drift)',
        '\n## Evidence',
        signal.detail,
        '\n## Run',
        runUrl || '(run url unavailable)',
        '\n## Definition of done',
        '- Raise the key limit in Vercel and ops/registry/spend.json together, or cut the traffic behind the key, and say which here.',
        "- One issue per key, level and month: this month's later runs leave this issue alone.",
      ].join('\n'),
      priority: signal.priority,
      createStateName: 'Todo',
      preserveExisting: true,
      reopenTerminal: false,
      apiKey,
      fetchImpl,
    });
    results.push({ fingerprint: signal.fingerprint, ...result });
  }
  return results;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  if (env.REMEDIATION_INTAKE_DISABLED === '1') {
    console.log(JSON.stringify({ ok: true, action: 'disabled' }));
    return 0;
  }
  let receipt;
  try {
    receipt = JSON.parse(readFileSync(argv[0], 'utf8'));
  } catch {
    console.log(
      `::error title=AI key limits unsignalled::No routing-check receipt at ${argv[0]}; monthly key limits were not checked this run.`
    );
    return 1;
  }
  const results = await fileKeyLimitSignals({
    receipt,
    runUrl: env.REMEDIATION_RUN_URL,
    apiKey: env.LINEAR_API_KEY,
  });
  console.log(JSON.stringify({ ok: results.every(r => r.ok), results }));
  const failed = results.filter(r => !r.ok);
  for (const r of failed)
    console.log(
      `::error title=AI key limit signal not filed::${r.fingerprint}: ${r.reason}`
    );
  return failed.length > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().then(code => process.exit(code));
