/**
 * Stripe Connect Return - GET
 *
 * Stripe redirects here after the artist completes (or exits) the onboarding
 * flow. Coming back does not prove setup is finished, so this only opens
 * payment settings, which reads the account's live status from Stripe.
 */

import { NextResponse } from 'next/server';
import { APP_ROUTES } from '@/constants/routes';
import { publicEnv } from '@/lib/env-public';
import { NO_STORE_HEADERS } from '@/lib/http/headers';

export const runtime = 'nodejs';

export function GET() {
  return NextResponse.redirect(
    `${publicEnv.NEXT_PUBLIC_APP_URL}${APP_ROUTES.SETTINGS_PAYMENTS}`,
    { headers: NO_STORE_HEADERS }
  );
}
