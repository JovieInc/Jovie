import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createTestAccountLease } from '@/lib/accounts/test-account-lease';
import { cronBearerAccess } from '@/lib/api/cron-bearer-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { TEST_ACCOUNT_LEASE_PURPOSES } from '@/lib/db/schema/test-account-leases';
import { env } from '@/lib/env-server';

export const runtime = 'nodejs';

const ROUTE = '/api/internal/test-accounts';

const bodySchema = z.object({
  owner: z.string().min(1).max(40),
  runId: z.string().min(1).max(64),
  purpose: z.enum(TEST_ACCOUNT_LEASE_PURPOSES).optional(),
  ttlHours: z.number().positive().max(168).optional(),
  /** Lease an address on the canary inbox, which really receives email. */
  inbox: z.boolean().optional(),
});

/**
 * Leases a production test account to an agent run. The server mints the
 * address; the caller only says who it is, which run, and for how long.
 * The response carries the address to sign up with and a release token,
 * shown once. Nothing is deleted here: the cleanup job removes the account
 * after the lease expires (or after an early release).
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: cronBearerAccess(ROUTE),
    body: { schema: bodySchema },
    errorMessage: 'Failed to lease a test account',
  },
  async ({ body: { inbox, ...body }, responseHeaders }) => {
    const result = await runAtomicDbOperation(
      tx =>
        createTestAccountLease(tx, {
          ...body,
          ...(inbox
            ? { inboxMailboxBase: env.E2E_PROD_SIGNUP_EMAIL_BASE ?? '' }
            : {}),
        }),
      { actorId: 'jovie-test-account-lease', system: true, retry: 'never' }
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: result.reason },
        {
          status: result.reason === 'invalid_input' ? 400 : 429,
          headers: responseHeaders,
        }
      );
    }
    console.info(
      '[test-account-lease] created',
      JSON.stringify({
        leaseId: result.leaseId,
        owner: body.owner,
        runId: body.runId,
        expiresAt: result.expiresAt,
      })
    );
    return NextResponse.json(
      { contract: 'test-account-lease/v1', ...result },
      { status: 201, headers: responseHeaders }
    );
  }
);
