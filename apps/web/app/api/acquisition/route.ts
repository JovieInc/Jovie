import { sql as drizzleSql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { stageForFunnelPath } from '@/lib/acquisition/artist-offer-funnel';
import { recordArtistOfferStage } from '@/lib/acquisition/artist-offer-funnel.server';
import {
  FIRST_TOUCH_COOKIE,
  openFirstTouchEnvelope,
} from '@/lib/acquisition/first-touch-envelope';
import { toReceiptFirstTouch } from '@/lib/acquisition/first-touch-receipt';
import { upsertAndLinkJourney } from '@/lib/acquisition/journey-link';
import { isSyntheticTraffic } from '@/lib/acquisition/synthetic-traffic';
import { getCachedAuth } from '@/lib/auth/cached';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { isVisualCaptureSyntheticAuthEnabled } from '@/lib/e2e/runtime';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { parseJsonBody } from '@/lib/http/parse-json';
import {
  toRecordedAddress,
  toRecordedReferrer,
} from '@/lib/privacy/recorded-address';
import {
  acquisitionCaptureGlobalLimiter,
  acquisitionCaptureIpLimiter,
  createRateLimitHeaders,
  getClientIP,
  type RateLimitResult,
  rateLimitDenialMessage,
  rateLimitDenialStatus,
} from '@/lib/rate-limit';
import { claimTrafficWrite } from '@/lib/traffic/write-dedupe';

export const runtime = 'nodejs';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const captureSchema = z.object({
  action: z.literal('capture').optional(),
  acquisitionId: z.string().uuid(),
  capturedAt: z.string().datetime(),
  /** Current pathname; a funnel page view (e.g. /pricing) records its stage. */
  currentPath: z.string().max(2000).optional(),
  firstTouch: z
    .object({
      source: z.string().max(200).optional(),
      medium: z.string().max(200).optional(),
      campaign: z.string().max(200).optional(),
      term: z.string().max(200).optional(),
      content: z.string().max(200).optional(),
      referrer: z.string().max(2000).optional(),
      landingPath: z.string().max(2000).optional(),
      claimId: z.string().max(128).optional(),
      runId: z.string().max(128).optional(),
      candidateId: z.string().max(128).optional(),
      offerVersion: z.string().max(128).optional(),
    })
    .strict(),
});
const revokeSchema = z.object({
  action: z.literal('revoke'),
  acquisitionId: z.string().uuid(),
});
const requestSchema = z.union([captureSchema, revokeSchema]);

const ANONYMOUS_ACTOR_ID = 'system:acquisition-capture';
const ACQUISITION_GLOBAL_RATE_LIMIT_KEY = 'global';
export const ACQUISITION_MAX_BODY_BYTES = 64 * 1024;

function invalidEvidenceResponse() {
  return NextResponse.json(
    { error: 'Invalid acquisition evidence' },
    { status: 400, headers: NO_STORE_HEADERS }
  );
}

function rateLimitResponse(result: RateLimitResult) {
  return NextResponse.json(
    {
      error: rateLimitDenialMessage(
        result,
        'Too many acquisition requests. Please try again later.',
        'Acquisition capture is temporarily unavailable. Please try again later.'
      ),
    },
    {
      status: rateLimitDenialStatus(result),
      headers: {
        ...NO_STORE_HEADERS,
        ...createRateLimitHeaders(result),
      },
    }
  );
}

/**
 * Persist first touch and, when authenticated, link exactly that browser
 * journey and its events to the app user in one SQL statement. The guards
 * prevent one acquisition id from being reassigned across users.
 */
export async function POST(request: NextRequest) {
  // Secretless PR visual capture has no database. Keep the render probe
  // deterministic without claiming that acquisition evidence was persisted.
  if (isVisualCaptureSyntheticAuthEnabled()) {
    return NextResponse.json({ recorded: false, linked: false });
  }

  // Charge the client budget first so one address cannot burn the shared
  // ceiling after it has been denied. Both durable checks happen before body
  // parsing and every persistence path; an unavailable backend fails closed.
  const clientLimit = await acquisitionCaptureIpLimiter.limit(
    getClientIP(request)
  );
  if (!clientLimit.success) return rateLimitResponse(clientLimit);

  const globalLimit = await acquisitionCaptureGlobalLimiter.limit(
    ACQUISITION_GLOBAL_RATE_LIMIT_KEY
  );
  if (!globalLimit.success) return rateLimitResponse(globalLimit);

  const body = await parseJsonBody<unknown>(request, {
    route: 'POST /api/acquisition',
    headers: NO_STORE_HEADERS,
    maxBodySize: ACQUISITION_MAX_BODY_BYTES,
    redactParseErrors: true,
  });
  if (!body.ok) {
    return body.response.status === 413
      ? body.response
      : invalidEvidenceResponse();
  }

  const parsed = requestSchema.safeParse(body.data);
  if (!parsed.success) return invalidEvidenceResponse();

  const envelope = await openFirstTouchEnvelope(
    request.cookies.get(FIRST_TOUCH_COOKIE)?.value
  );
  const signed = envelope?.agentIntent ? envelope : null;
  if (parsed.data.action === 'revoke') {
    await db.execute(drizzleSql`
      UPDATE acquisition_journeys
      SET consent_state = 'revoked', consent_revoked_at = now(), updated_at = now()
      WHERE id = ${signed?.id ?? parsed.data.acquisitionId}::uuid
        AND consent_revoked_at IS NULL
    `);
    return NextResponse.json({ recorded: true, linked: false });
  }

  // `getCachedAuth().userId` is the app `users.id` UUID, not the Better Auth
  // id. Matching it against `users.better_auth_user_id` linked 0 of 28,156
  // production journeys in 30 days, so the sign-in stage always read 0.
  const { userId: authUserId } = await getCachedAuth();
  const appUserId =
    typeof authUserId === 'string' && UUID_PATTERN.test(authUserId)
      ? authUserId
      : null;
  // Agent fields never come from a request body or unsigned query parameters.
  const acquisitionId = signed?.id ?? parsed.data.acquisitionId;
  const capturedAt = signed
    ? new Date(signed.iat).toISOString()
    : parsed.data.capturedAt;
  const firstTouchJson = JSON.stringify({
    ...(signed
      ? toReceiptFirstTouch(signed)
      : {
          ...parsed.data.firstTouch,
          landingPath: toRecordedAddress(parsed.data.firstTouch.landingPath),
          referrer: toRecordedReferrer(parsed.data.firstTouch.referrer),
        }),
    ...(isSyntheticTraffic(request.headers) ? { synthetic: true } : {}),
  });

  // AcquisitionCapture re-fires on consent-ready, on every consent change and
  // on every client-side navigation into a funnel path, so one browser journey
  // writes the same evidence repeatedly. Collapse repeats durably before the
  // transaction. Tradeoff: a second capture of the same journey + path inside
  // the window is dropped, so a mid-window first-touch edit is not persisted.
  // The user id is part of the key: the anonymous capture and the post-sign-in
  // link remain two writes.
  const claim = await claimTrafficWrite([
    'acquisition',
    acquisitionId,
    parsed.data.currentPath ?? '',
    appUserId ?? 'anonymous',
  ]);
  if (claim === 'duplicate') {
    return NextResponse.json({
      recorded: true,
      linked: false,
      acquisitionId,
    });
  }

  // One transaction: the upsert and the user link must both commit (they are
  // separate statements; see lib/acquisition/journey-link.ts).
  const linked = await runAtomicDbOperation(
    tx =>
      upsertAndLinkJourney(tx, {
        acquisitionId,
        firstTouchJson,
        capturedAt: new Date(capturedAt),
        appUserId,
      }),
    // Never a request-derived value (legacy-transaction.ts actor contract).
    // Read committed: parallel tabs share one acquisition id, and serializable
    // turned every concurrent upsert after the first into a 40001 and a 500.
    // Row locks keep each statement safe; the user_id unique index still
    // refuses a second journey for one user.
    {
      actorId: ANONYMOUS_ACTOR_ID,
      system: true,
      retry: 'never',
      isolationLevel: 'read committed',
    }
  );

  const funnelStage = stageForFunnelPath(parsed.data.currentPath);
  if (funnelStage) {
    await recordArtistOfferStage(acquisitionId, funnelStage);
  }

  return NextResponse.json({
    recorded: true,
    linked,
    acquisitionId,
  });
}
