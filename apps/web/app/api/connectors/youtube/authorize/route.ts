import { NextResponse } from 'next/server';
import { z } from 'zod';
import { APP_ROUTES } from '@/constants/routes';
import { getCachedAuth } from '@/lib/auth/cached';
import { sanitizeRedirectUrl } from '@/lib/auth/constants';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { signGoogleOAuthState } from '@/lib/connectors/google-calendar/oauth-state';
import { getOAuthScopesForBundle } from '@/lib/connectors/registry';
import { youtubeOAuthRedirectUri } from '@/lib/connectors/youtube/oauth';
import { db } from '@/lib/db';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const querySchema = z.object({
  creatorProfileId: z.string().uuid(),
  returnTo: z.string().startsWith('/').default(APP_ROUTES.LIBRARY),
});

// Failures return to the page that started the connect (Settings shows the
// "did not finish" banner there); an unsafe or absent returnTo falls back to
// Library.
function redirectError(origin: string, returnTo: string | null, error: string) {
  const target = new URL(
    sanitizeRedirectUrl(returnTo) ?? APP_ROUTES.LIBRARY,
    origin
  );
  target.searchParams.set('error', error);
  return NextResponse.redirect(target, { status: 302 });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    creatorProfileId: url.searchParams.get('creatorProfileId'),
    returnTo: url.searchParams.get('returnTo') ?? APP_ROUTES.LIBRARY,
  });
  const requestedReturnTo = url.searchParams.get('returnTo');
  if (!parsed.success) {
    return redirectError(url.origin, requestedReturnTo, 'youtube_profile');
  }

  try {
    const { userId } = await getCachedAuth();
    if (!userId)
      return NextResponse.redirect(`${url.origin}/sign-in`, { status: 302 });
    const access = await getExactProfileAccess(
      db,
      userId,
      parsed.data.creatorProfileId
    );
    if (!access.ok) {
      return redirectError(
        url.origin,
        requestedReturnTo,
        'youtube_profile_access'
      );
    }
    const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
    if (!clientId || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
      return redirectError(
        url.origin,
        requestedReturnTo,
        'youtube_not_configured'
      );
    }

    const returnTo =
      sanitizeRedirectUrl(parsed.data.returnTo) ?? APP_ROUTES.LIBRARY;
    const state = signGoogleOAuthState({
      userId,
      creatorProfileId: parsed.data.creatorProfileId,
      returnTo,
    });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: youtubeOAuthRedirectUri(url.origin),
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
      scope: getOAuthScopesForBundle('youtube').join(' '),
    });
    return NextResponse.redirect(
      `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      { status: 302 }
    );
  } catch (error) {
    await captureError('YouTube OAuth authorize failed', error);
    return redirectError(url.origin, requestedReturnTo, 'youtube_oauth_start');
  }
}
