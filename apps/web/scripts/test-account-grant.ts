#!/usr/bin/env tsx
/**
 * Time-boxed grants on the production test fixtures (B13).
 *
 *   doppler run -p jovie-web -c prd -- pnpm --filter @jovie/web \
 *     test-account:grant grant --fixture admin-readback --owner ovie --run R
 *   ... test-account:grant release --fixture admin-readback
 *   ... test-account:grant status
 *
 * Agents run this only through the `Test account grants` workflow on main.
 * Every write goes through `lib/accounts/test-account-grants.ts`, which
 * acts only on the fixture accounts in its spec; the scheduled cleanup job
 * ends each grant when its time is up.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { runTestAccountGrantCommand } from '@/lib/accounts/test-account-grant-command';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      fixture: { type: 'string' },
      owner: { type: 'string' },
      run: { type: 'string' },
      'ttl-hours': { type: 'string' },
      receipt: { type: 'string' },
    },
  });
  const { ok, receipt } = await runAtomicDbOperation(
    tx =>
      runTestAccountGrantCommand(tx, {
        command: positionals[0] ?? '',
        fixture: values.fixture,
        owner: values.owner,
        run: values.run,
        ttlHours: values['ttl-hours'],
      }),
    { actorId: 'jovie-test-account-grant', system: true, retry: 'never' }
  );
  const text = JSON.stringify(receipt, null, 2);
  if (values.receipt) writeFileSync(values.receipt, `${text}\n`);
  process.stdout.write(`${text}\n`);
  if (!ok) process.exitCode = 1;
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch(error => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exit(1);
  });
