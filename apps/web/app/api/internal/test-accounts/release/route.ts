import { NextResponse } from 'next/server';
import { z } from 'zod';
import { releaseTestAccountLease } from '@/lib/accounts/test-account-lease';
import { cronBearerAccess } from '@/lib/api/cron-bearer-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { writeServerLog } from '@/lib/utils/server-log';

export const runtime = 'nodejs';

const ROUTE = '/api/internal/test-accounts/release';

const bodySchema = z.object({
  leaseId: z.string().min(1).max(64),
  releaseToken: z.string().min(1).max(64),
});

/**
 * Early release by the lease's owner: needs the release token handed out
 * at creation. Moves the lease's expiry to now so the next cleanup run
 * removes the account. Deletes nothing itself.
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: cronBearerAccess(ROUTE),
    body: { schema: bodySchema },
    errorMessage: 'Failed to release a test account lease',
  },
  async ({ body, responseHeaders }) => {
    const result = await runAtomicDbOperation(
      tx => releaseTestAccountLease(tx, body),
      { actorId: 'jovie-test-account-lease', system: true, retry: 'never' }
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: result.reason },
        { status: 404, headers: responseHeaders }
      );
    }
    writeServerLog('info', '[test-account-lease] released');
    return NextResponse.json(
      { contract: 'test-account-lease/v1', ...result },
      { status: 200, headers: responseHeaders }
    );
  }
);
