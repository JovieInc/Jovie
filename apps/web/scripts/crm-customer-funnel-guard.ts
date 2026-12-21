/**
 * Count-only guard for the CRM captain (JOV-17531): prints the canonical
 * customer funnel stage counts from `getCanonicalContactMetrics`, never rows.
 *
 *   NODE_OPTIONS=--conditions=react-server doppler run --project jovie-web \
 *     --config dev -- pnpm --filter @jovie/web exec tsx scripts/crm-customer-funnel-guard.ts
 */
import { getCanonicalContacts } from '@/lib/admin/contacts';

async function main() {
  const { metrics } = await getCanonicalContacts({
    page: 1,
    pageSize: 1,
    throwOnError: true,
  });
  process.stdout.write(`${JSON.stringify(metrics)}\n`);
}

main().then(
  () => process.exit(0),
  () => {
    process.stderr.write('CRM funnel guard failed. Output suppressed.\n');
    process.exit(1);
  }
);
