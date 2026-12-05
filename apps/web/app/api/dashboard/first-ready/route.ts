import * as Sentry from '@sentry/nextjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { signedInAccess } from '@/lib/api/signed-in-access';
import { getCachedCurrentUser } from '@/lib/auth/cached';
import { FIRST_DASHBOARD_READY_TIMEOUT_MS } from '@/lib/monitoring/first-dashboard-ready';
import { navigationTelemetryLimiter } from '@/lib/rate-limit';
import { trackServerEvent } from '@/lib/server-analytics';
import { getAccountMetricCohort } from '@/lib/utils/email';

const ROUTE = '/api/dashboard/first-ready';
const MAX_BODY_BYTES = 512;
// A timed-out load reports the timeout plus one frame of slack.
const MAX_MS = FIRST_DASHBOARD_READY_TIMEOUT_MS + 1_000;

const ms = z.number().int().min(0).max(MAX_MS);

const sampleSchema = z
  .object({
    durationMs: ms,
    serverMs: ms,
    documentMs: ms,
    bootMs: ms,
    settleMs: ms,
    outcome: z.enum(['reached', 'dropped']),
    newAccount: z.boolean(),
  })
  .strict();

const PHASE_METRICS = {
  duration: 'durationMs',
  server: 'serverMs',
  document: 'documentMs',
  boot: 'bootMs',
  settle: 'settleMs',
} as const;

/**
 * The same sample as a Sentry distribution, so p50 and p95 per cohort read
 * from Sentry without production database access (JOV-14411). Values and the
 * cohort only, never an identifier. Telemetry never fails the beacon.
 */
function recordFirstDashboardDistribution(
  sample: z.infer<typeof sampleSchema>,
  cohort: string
) {
  try {
    const attributes = {
      cohort,
      outcome: sample.outcome,
      new_account: sample.newAccount,
    };
    for (const [phase, key] of Object.entries(PHASE_METRICS)) {
      Sentry.metrics?.distribution(
        `first_dashboard_ready.${phase}`,
        sample[key],
        {
          unit: 'millisecond',
          attributes,
        }
      );
    }
  } catch {
    // The stored event is the record; a metrics failure drops only the copy.
  }
}

const accepted = (headers: Readonly<Record<string, string>>) =>
  new NextResponse(null, { status: 204, headers });

/**
 * Durable sink for time to fully loaded first dashboard
 * (first-dashboard-ready/v1). One beacon per hard shell load. Authentication
 * is the abuse boundary and supplies the reporting cohort, so synthetic and
 * test principals never count as customers; no identifier is stored.
 * Fire-and-forget: a rate-limited sample is acknowledged and dropped.
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: signedInAccess(),
    rateLimit: async ({ auth, responseHeaders }) => {
      const result = await navigationTelemetryLimiter.limit(
        `first-dashboard:${auth.userId}`
      );
      return result.success ? null : accepted(responseHeaders);
    },
    body: { schema: sampleSchema, maxBodySize: MAX_BODY_BYTES },
  },
  async ({ body, responseHeaders }) => {
    const user = await getCachedCurrentUser().catch(() => null);
    const cohort = getAccountMetricCohort(
      user?.primaryEmailAddress?.emailAddress
    );
    await trackServerEvent('first_dashboard_ready', {
      duration_ms: body.durationMs,
      server_ms: body.serverMs,
      document_ms: body.documentMs,
      boot_ms: body.bootMs,
      settle_ms: body.settleMs,
      outcome: body.outcome,
      new_account: body.newAccount,
      cohort,
    });
    recordFirstDashboardDistribution(body, cohort);
    return accepted(responseHeaders);
  }
);
