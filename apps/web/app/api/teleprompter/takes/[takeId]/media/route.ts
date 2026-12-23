import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { teleprompterTakeErrorResponse } from '@/lib/teleprompter/takes/route-error';
import { createTeleprompterTakePlaybackUrl } from '@/lib/teleprompter/takes/server';

export const runtime = 'nodejs';

interface RouteParams {
  readonly params: Promise<{ readonly takeId: string }>;
}

const ROUTE = '/api/teleprompter/takes/[takeId]/media';

/**
 * Checks the owner, then sends the browser to a short-lived link for that one
 * video. Storage answers the byte ranges a player asks for while seeking.
 */
export const GET = defineRoute(
  { route: ROUTE, access: signedInAccess() },
  async ({ auth }: SignedInRouteInput, { params }: RouteParams) => {
    const { takeId } = await params;
    try {
      const url = await createTeleprompterTakePlaybackUrl(auth.userId, takeId);
      return NextResponse.redirect(url, {
        status: 307,
        headers: { ...NO_STORE_HEADERS, 'Referrer-Policy': 'no-referrer' },
      });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);
