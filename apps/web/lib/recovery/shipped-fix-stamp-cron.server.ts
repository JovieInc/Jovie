import 'server-only';

import { recordShippedFixDeploys } from './probes.server';

type SubJobRunner<T> = (
  name: string,
  job: () => Promise<Record<string, unknown>>
) => Promise<T>;

/**
 * JOV-12766 release event, scheduled instead of booted.
 *
 * The production boot hook used to POST /api/internal/ovie/fix-deploy-stamp
 * once per lambda boot. Booting a function cold-started the stamp function,
 * whose own boot fired another POST, so 2026-12-09 recorded 8,623 stamp
 * requests and the same number of database writes for a receipt that is
 * idempotent (`setIfAbsent`). Run from /api/cron/frequent instead: one shared
 * cold start every 30 minutes, and a shipped fix is stamped within 30 minutes
 * of its deploy.
 *
 * Never called from instrumentation.ts: that file is bundled into every
 * serverless function, and this module's recovery/database chain would push
 * auth/ios/complete past Vercel's 250 MB uncompressed-function-size limit.
 */
export function shippedFixDeployStampCronJob<T>(
  run: SubJobRunner<T>
): Promise<T> {
  return run('shippedFixDeployStamp', async () => {
    await recordShippedFixDeploys();
    return { stamped: true };
  });
}
