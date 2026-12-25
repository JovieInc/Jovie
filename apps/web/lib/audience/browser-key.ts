import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { AUDIENCE_ANON_COOKIE } from '@/constants/app';
import { permitsAudienceTracking } from '@/lib/audience/visit-consent';
import {
  CONSENT_COOKIE_NAME,
  parseConsentCookieValue,
  TRACKING_CONSENT_COOKIE_NAME,
} from '@/lib/cookies/consent-state';
import type { DbOrTransaction } from '@/lib/db';
import { audienceActions } from '@/lib/db/schema/analytics';
import {
  PAC_IDENTITY_BLOCKED_CONSENTS,
  type PacConsentState,
} from '@/lib/tracking/pac-events-shared';

export function browserKey(
  request: Partial<Pick<NextRequest, 'cookies' | 'headers'>>,
  artist: string
) {
  const { cookies, headers } = request;
  if (!cookies || !headers) return null;
  const consent = parseConsentCookieValue(
    cookies.get(CONSENT_COOKIE_NAME)?.value
  );
  const secGpc = headers.get('sec-gpc');
  const dnt = headers.get('dnt');
  const trackingConsent = cookies.get(TRACKING_CONSENT_COOKIE_NAME)?.value;
  const state: PacConsentState =
    secGpc === '1' || dnt === '1' || dnt === 'yes'
      ? 'gpc-opted-out'
      : trackingConsent === 'rejected' || consent?.analytics === false
        ? 'rejected'
        : consent
          ? 'accepted'
          : 'undecided';
  if (
    PAC_IDENTITY_BLOCKED_CONSENTS.includes(state) ||
    !permitsAudienceTracking({ cookies, headers })
  )
    return null;
  const id = cookies.get(AUDIENCE_ANON_COOKIE)?.value;
  if (!id || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    return null;
  return createHash('sha256')
    .update(JSON.stringify([artist, id]))
    .digest('hex');
}

export async function returningFan(
  tx: Pick<DbOrTransaction, 'select'>,
  artist: string,
  key: string | null
) {
  if (!key) return null;
  // One signup action per member/browser. Two matches mean a shared browser.
  const matches = await tx
    .select({ id: audienceActions.audienceMemberId })
    .from(audienceActions)
    .where(
      and(
        eq(audienceActions.creatorProfileId, artist),
        eq(audienceActions.legacyKey, `signup:${key}`)
      )
    )
    .limit(2);
  return matches.length === 1 ? matches[0].id : null;
}
