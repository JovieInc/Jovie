import { type NextRequest, NextResponse } from 'next/server';
import { claimUnavailable } from '@/app/claim/claim-unavailable';
import { recordArtistOfferStage } from '@/lib/acquisition/artist-offer-funnel.server';
import { claimHrefWithAttribution } from '@/lib/claim/attribution';
import {
  applyPendingClaimCookie,
  writePendingClaimContext,
} from '@/lib/claim/context';
import { buildClaimRedirectUrl } from '@/lib/claim/redirect-origin';
import {
  clearLeadAttributionCookie,
  lookupLeadByClaimToken,
  markLeadClaimPageViewedFromToken,
  setLeadAttributionCookieFromToken,
} from '@/lib/leads/funnel-events';
import { isTokenBackedClaimEligibleIdentity } from '@/lib/profile/public-profile-identity-policy';
import {
  claimTokenAccessLimiter,
  createRateLimitHeaders,
  getClientIP,
  rateLimitDenialMessage,
  rateLimitDenialStatus,
} from '@/lib/rate-limit';
import { hashClaimToken } from '@/lib/security/claim-token';
import { getProfileByUsername } from '@/lib/services/profile';
import {
  isClaimTokenValid,
  lookupUsernameByClaimToken,
} from '@/lib/services/profile/queries';
import { ACQUISITION_COOKIE_NAME } from '@/lib/tracking/consent';

interface ClaimTokenRouteContext {
  readonly params: Promise<{ readonly token: string }>;
}

function buildAbsoluteUrl(request: NextRequest, pathname: string): URL {
  return buildClaimRedirectUrl(request, pathname);
}

export async function GET(
  request: NextRequest,
  { params }: ClaimTokenRouteContext
): Promise<NextResponse> {
  const { token } = await params;

  if (!token) {
    return NextResponse.redirect(buildAbsoluteUrl(request, '/'));
  }

  // Throttle this unauthenticated entry before any DB work: each hit runs
  // several profile/lead reads plus lead/cookie writes. Fail closed when Redis
  // is unavailable so claim entry cannot become an unbounded write surface.
  const clientIp = getClientIP(request);
  const rateLimit = await claimTokenAccessLimiter.limit(clientIp);
  if (!rateLimit.success) {
    return claimUnavailable(
      request,
      rateLimitDenialMessage(
        rateLimit,
        'Too many requests',
        'Claim entry is temporarily unavailable. Please try again later.'
      ),
      {
        status: rateLimitDenialStatus(rateLimit),
        headers: createRateLimitHeaders(rateLimit),
      }
    );
  }

  const username = await lookupUsernameByClaimToken(token);
  if (!username || !isTokenBackedClaimEligibleIdentity(username)) {
    await clearLeadAttributionCookie();
    return NextResponse.redirect(buildAbsoluteUrl(request, '/'));
  }

  const isValid = await isClaimTokenValid(username, token);
  if (!isValid) {
    await clearLeadAttributionCookie();
    return NextResponse.redirect(
      buildAbsoluteUrl(request, `/${encodeURIComponent(username)}?claim=1`)
    );
  }

  const profile = await getProfileByUsername(username);
  if (!profile) {
    await clearLeadAttributionCookie();
    return NextResponse.redirect(buildAbsoluteUrl(request, '/'));
  }

  const lead = await lookupLeadByClaimToken(token);

  const claimTokenHash = await hashClaimToken(token);

  // Golden-path entry cohort. Consent-gated: no journey id, nothing recorded.
  await recordArtistOfferStage(
    request.cookies.get(ACQUISITION_COOKIE_NAME)?.value,
    'claim-link-open'
  );
  await setLeadAttributionCookieFromToken(token);
  await markLeadClaimPageViewedFromToken(token);
  const context = await writePendingClaimContext({
    mode: 'token_backed',
    creatorProfileId: profile.id,
    username: profile.usernameNormalized,
    claimTokenHash,
    leadId: lead?.id ?? null,
    expectedSpotifyArtistId: profile.spotifyId ?? null,
  });

  // A held lead-built page is private, so the claim link cannot land on a
  // preview of it. Hand off to the claim route, which starts auth with the
  // pending claim context; the page publishes when the artist claims.
  const destination =
    profile.isPublic !== false
      ? `/${encodeURIComponent(profile.usernameNormalized)}?claim=1`
      : `/${encodeURIComponent(profile.usernameNormalized)}/claim?token=${encodeURIComponent(token)}&next=auth`;

  return applyPendingClaimCookie(
    NextResponse.redirect(
      buildAbsoluteUrl(
        request,
        claimHrefWithAttribution(destination, request.nextUrl.searchParams)
      )
    ),
    context
  );
}
