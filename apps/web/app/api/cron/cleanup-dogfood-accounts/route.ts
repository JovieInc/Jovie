import { NextResponse } from 'next/server';
import {
  runDogfoodTmpCleanup,
  TEST_ACCOUNT_CLEANUP_FAMILIES,
  type TestAccountCleanupFamily,
} from '@/lib/accounts/dogfood-tmp-cleanup';
import { closeLeasedClaimCard } from '@/lib/accounts/leased-claim-card.server';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { verifyCronRequest } from '@/lib/cron/auth';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { invalidateHandleCache } from '@/lib/onboarding/handle-availability-cache';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ROUTE = '/api/cron/cleanup-dogfood-accounts';

/** Cron-secret gate; the denial keeps verifyCronRequest's status and body. */
const cronAccess: AccessPolicy<null> = {
  name: 'cron',
  async authorize(request) {
    const failure = verifyCronRequest(request, { route: ROUTE });
    if (!failure) return { ok: true, auth: null };
    return { ok: false, status: failure.status, body: await failure.json() };
  },
};

/**
 * Removes ephemeral founder dogfood accounts (`+dogfood-tmp-<id>`) older than
 * seven days. Cron-secret guarded. Dry run unless `?apply=1`; the report is
 * counts and redacted tmp ids only. Long-lived dogfood accounts never match.
 * `?family=prodcert-run` sweeps the per-run production certification users
 * (older than two days) instead; the fixed canaries never match either.
 * `?family=leased` sweeps agent test accounts whose lease expired (the
 * family the `frequent` cron applies). The older families skip any address
 * a lease covers. `?inventory=1` adds every matched account (redacted id,
 * creation date, the rule that identified it) to the report; read only
 * unless `apply=1` is also set.
 */
export const GET = defineRoute(
  { route: ROUTE, access: cronAccess },
  async ({ request, responseHeaders }) => {
    const apply = request.nextUrl.searchParams.get('apply') === '1';
    const requested = request.nextUrl.searchParams.get('family');
    const family: TestAccountCleanupFamily =
      TEST_ACCOUNT_CLEANUP_FAMILIES.find(name => name === requested) ??
      'dogfood-tmp';
    const inventory = request.nextUrl.searchParams.get('inventory') === '1';
    try {
      const report = await runDogfoodTmpCleanup(
        {
          atomic: fn =>
            runAtomicDbOperation(fn, {
              actorId: 'jovie-dogfood-tmp-cleanup',
              system: true,
              retry: 'never',
            }),
        },
        {
          apply,
          family,
          inventory,
          inboxMailboxBase: env.E2E_PROD_SIGNUP_EMAIL_BASE,
          closeClaimCard: closeLeasedClaimCard,
          // Same cache busting as account deletion: freed handles show as
          // available and removed profiles stop serving.
          afterRemoval: async handles => {
            for (const handle of handles) {
              await invalidateHandleCache(handle);
              await invalidateProfileCache(handle);
            }
          },
        }
      );
      logger.info('Dogfood tmp account cleanup complete', {
        mode: report.mode,
        family,
        matched: report.matched,
        removed: report.removed,
        skippedOpenClaimCard: report.skippedOpenClaimCard ?? 0,
      });
      return NextResponse.json(
        { success: true, ...report },
        { status: 200, headers: responseHeaders }
      );
    } catch (error) {
      await captureError('Dogfood tmp account cleanup failed', error, {
        route: ROUTE,
      });
      return NextResponse.json(
        { success: false, error: 'cleanup_failed' },
        { status: 500, headers: responseHeaders }
      );
    }
  }
);
