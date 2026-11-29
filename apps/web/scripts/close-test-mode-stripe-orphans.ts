#!/usr/bin/env tsx
/**
 * ONE-TIME BACKLOG TOOL — NOT WIRED TO ANY CRON, WORKFLOW OR DEPLOY STEP.
 *
 * Drains stored TEST-mode Stripe webhook rows (payload livemode false) that
 * are still unprocessed (JOV-14727, JOV-7558). Each row goes through the
 * canonical replay path: an event whose owner or subscription does not exist
 * in this database is closed as processed with reason `test_mode_orphan`; an
 * event that does resolve is applied exactly as the daily replay would apply
 * it. LIVEMODE rows are never selected. No Stripe write API is called.
 *
 * Dry run by default (prints the test-mode backlog count). Changing rows
 * needs `--apply`, run deliberately by the founder against the target DB:
 *
 *   pnpm --filter @jovie/web exec tsx scripts/close-test-mode-stripe-orphans.ts
 *   pnpm --filter @jovie/web exec tsx scripts/close-test-mode-stripe-orphans.ts --apply
 */

import { fileURLToPath } from 'node:url';
import { and, sql as drizzleSql, isNull } from 'drizzle-orm';
import { replayUnprocessedStripeWebhooks } from '@/lib/billing/webhook-replay';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { withSystemIngestionSession } from '@/lib/ingestion/session';

const BATCH_SIZE = 50;
const MAX_BATCHES = 100;

async function countTestModeBacklog(): Promise<number> {
  const [row] = await withSystemIngestionSession(tx =>
    tx
      .select({ count: drizzleSql<number>`count(*)` })
      .from(stripeWebhookEvents)
      .where(
        and(
          isNull(stripeWebhookEvents.processedAt),
          drizzleSql`${stripeWebhookEvents.payload} ->> 'livemode' = 'false'`
        )
      )
  );
  return Number(row?.count ?? 0);
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const before = await countTestModeBacklog();
  console.log(`Unprocessed test-mode Stripe webhook rows: ${before}`);
  if (!apply) {
    console.log('Dry run. Re-run with --apply to drain them.');
    return;
  }

  const totals = { processed: 0, orphans: 0, failed: 0, flagged: 0 };
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const summary = await replayUnprocessedStripeWebhooks(new Date(), {
      testModeOnly: true,
      limit: BATCH_SIZE,
    });
    totals.processed += summary.processed;
    totals.orphans += summary.testModeOrphans.length;
    totals.failed += summary.failed.length + summary.blocked.length;
    totals.flagged += summary.needsReconciliation.length;
    const progressed = summary.processed + summary.testModeOrphans.length;
    // Failed rows keep their lease, so a batch with no progress means only
    // rows that need a human remain.
    if (progressed === 0) break;
  }

  console.log(JSON.stringify(totals));
  console.log(
    `Remaining unprocessed test-mode rows: ${await countTestModeBacklog()}`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('Test-mode Stripe orphan drain failed:', error);
    process.exitCode = 1;
  });
}
